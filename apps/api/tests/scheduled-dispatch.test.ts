import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { beforeEach, expect, test, vi } from 'vitest';
import { healthSignal, maintain, scheduled } from '../src/scheduled';
import { seedLocalDatabase } from '../src/db/seedData';

beforeEach(() => seedLocalDatabase(env.DB, true));

const event = (cron: string) => ({ cron, scheduledTime: Date.now(), noRetry() {} });
const invoke = async (name: string, cron: string) => {
  await env.SCHEDULED_OPERATIONS.getByName(name).run(cron);
};

test('cron awaits the private coordinator without running storage work in the front Worker', async () => {
  const run = vi.fn(async () => undefined);
  const target = {
    ...env,
    SCHEDULED_OPERATIONS: new Proxy(env.SCHEDULED_OPERATIONS, {
      get(target, key) {
        return key === 'getByName' ? getByName : Reflect.get(target, key);
      },
    }),
  };
  const getByName = vi.fn(() => ({ run }));
  await scheduled(event('0 3 * * *'), target as typeof env);
  expect(target.SCHEDULED_OPERATIONS.getByName).toHaveBeenCalledWith('recovery');
  expect(run).toHaveBeenCalledWith('0 3 * * *');
  expect((await env.RECOVERY.list()).objects).toHaveLength(0);
});

test('a coordinator failure fails the cron invocation instead of reporting success', async () => {
  const target = {
    ...env,
    SCHEDULED_OPERATIONS: new Proxy(env.SCHEDULED_OPERATIONS, {
      get(target, key) {
        if (key === 'getByName')
          return () => ({
            run: async () => {
              throw new Error('coordinator_unavailable');
            },
          });
        return Reflect.get(target, key);
      },
    }),
  };
  await expect(scheduled(event('*/5 * * * *'), target as typeof env)).rejects.toThrow(
    'coordinator_unavailable',
  );
});

test('overlapping daily and five-minute jobs serialize, and a failed job releases the queue', async () => {
  const stub = env.SCHEDULED_OPERATIONS.getByName('overlap-test');
  await runInDurableObject(stub, async (instance) => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const order: string[] = [];
    Reflect.set(instance, 'execute', async (cron: string) => {
      order.push(cron);
      if (cron === '0 3 * * *') {
        await barrier;
        throw new Error('synthetic_failure');
      }
    });
    const first = instance.run('0 3 * * *');
    const failed = expect(first).rejects.toThrow('synthetic_failure');
    const second = instance.run('*/5 * * * *');
    // Let the first asynchronous operation begin, while it remains held at the barrier.
    await Promise.resolve();
    const whileHeld = [...order];
    release();
    await failed;
    await second;
    expect(whileHeld).toEqual(['0 3 * * *']);
    expect(order).toEqual(['0 3 * * *', '*/5 * * * *']);
  });
});

test('unknown cron expressions are refused before any recovery write', async () => {
  await expect(invoke('invalid-cron', '* * * * *')).rejects.toThrow('unsupported_schedule');
  expect((await env.RECOVERY.list()).objects).toHaveLength(0);
});

test('the real coordinator publishes recovery signals and recovers after a failed cleanup', async () => {
  const stub = env.SCHEDULED_OPERATIONS.getByName('real-operations');
  await env.RECOVERY.put('backups/invalid.json', 'synthetic');
  await expect(invoke('real-operations', '*/5 * * * *')).rejects.toThrow('maintenance_failed');
  expect(await (await env.RECOVERY.get('operations/maintenance.json'))!.json()).toMatchObject({
    status: 'error',
  });
  await env.RECOVERY.delete('backups/invalid.json');
  await stub.run('0 3 * * *');
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
  for (const name of ['maintenance', 'backup'])
    expect(await (await env.RECOVERY.get(`operations/${name}.json`))!.json()).toMatchObject({
      status: 'ok',
    });
});

test('maintenance expires verification codes and browser grants at equality on the proof clock', async () => {
  const proofAt = Date.parse('2027-01-02T09:00:00Z');
  const insert = env.DB.prepare(
    "INSERT INTO clients(id,first_name,last_name,email,session_type_id) VALUES (?,'Studio','Fixture','fixture@example.invalid','01K00000000000000000000003')",
  );
  for (const [index, offset] of [-1, 0, 1].entries()) {
    const id = crypto.randomUUID(),
      link = crypto.randomUUID(),
      digest = String(index + 1).repeat(64);
    const deadline = new Date(proofAt + offset).toISOString();
    await env.DB.batch([
      insert.bind(id),
      env.DB.prepare(
        "INSERT INTO client_session_links(id,client_id,generation_id,token_hash,recipient_hash) VALUES (?,?,'fixture',?,?)",
      ).bind(link, id, digest, digest),
      env.DB.prepare(
        'INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at) VALUES (?,?,?,?,?)',
      ).bind(
        link,
        crypto.randomUUID(),
        digest,
        new Date(proofAt + offset - 15 * 60_000).toISOString(),
        deadline,
      ),
      env.DB.prepare(
        'INSERT INTO client_session_grants(link_id,grant_hash,created_at,expires_at) VALUES (?,?,?,?)',
      ).bind(link, digest, new Date(proofAt + offset - 30 * 86400_000).toISOString(), deadline),
    ]);
  }
  await maintain(env, {
    now: () => new Date('2026-11-13T12:00:00Z'),
    proofTime: async () => new Date(proofAt),
    fetch: async () => {
      throw new Error('Unexpected provider request');
    },
  });
  for (const table of ['client_session_codes', 'client_session_grants']) {
    const retained = (
      await env.DB.prepare('SELECT expires_at FROM ' + table).all<{ expires_at: string }>()
    ).results;
    expect
      .soft(retained.map((row) => row.expires_at))
      .toEqual([new Date(proofAt + 1).toISOString()]);
  }
});

test('health publishes aggregate sharing, verification and delivery failures without client data', async () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const groups = ['sharing', 'verification', 'delivery'];
  const insert = env.DB.prepare(
    "INSERT INTO audit_events(id,actor,action,outcome,request_id,entity_id,detail,at) VALUES (?,'actor@example.invalid',?,?,'fixture-correlation','private-fixture','{}',?)",
  );
  for (const [index, group] of groups.entries()) {
    for (let i = 0; i <= index; i++)
      await insert.bind(crypto.randomUUID(), group + '.failed', 'error', now.toISOString()).run();
    await insert.bind(crypto.randomUUID(), group + '.saved', 'ok', now.toISOString()).run();
    await insert
      .bind(
        crypto.randomUUID(),
        group + '.failed',
        'error',
        new Date(now.getTime() - 86400_001).toISOString(),
      )
      .run();
  }
  const signal = await healthSignal(env, {
    now: () => now,
    fetch: async (url) =>
      Response.json(
        String(url).includes('oauth2')
          ? { access_token: 'synthetic' }
          : { sendAs: [{ sendAsEmail: 'owner@example.invalid', isPrimary: true }] },
      ),
  });
  const stored = await (await env.RECOVERY.get('health/latest.json'))!.text();
  expect(stored === JSON.stringify(signal)).toBe(true);
  for (const marker of ['@', 'private-fixture', 'fixture-correlation', '/s/'])
    expect(stored.includes(marker)).toBe(false);
  expect(signal.failures).toMatchObject({ sharing: 1, verification: 2, delivery: 3 });
});
