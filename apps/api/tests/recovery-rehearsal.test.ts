import { env } from 'cloudflare:workers';
import { expect, test, vi } from 'vitest';
import rehearsal from '../../../scripts/cloudflare-recovery-rehearsal/worker';
import { seedLocalDatabase } from '../src/db/seedData';
import { reopenAfterRestore, restoreBackup } from '../src/services/backup';
import { deleteClient } from '../src/services/clientDeletion';
import { sha256 } from '../src/services/crypto';
import { createApp } from './helpers/app';
import { ownerHeaders } from './helpers/owner';
import {
  recoveryClientId,
  recoveryKey,
  recoverySnapshot,
  putRecoverySnapshot,
  recoveryTime,
} from './helpers/recovery-copy';

test.each([1, 2] as const)(
  'a v%i restore and retry preserve the last accepted questionnaire submission',
  async (version) => {
    await seedLocalDatabase(env.DB, true);
    const deletedClientId = '01K00000000000000000000004';
    const submittedInvite = '01K00000000000000000000005';
    const pendingInvite = '01K00000000000000000000006';
    const deletedInvite = '01K00000000000000000000007';
    const questionId = '01K00000000000000000000008';
    const questions = JSON.stringify([
      {
        id: questionId,
        prompt: 'Test setting',
        kind: 'short_text',
        options: null,
        required: true,
        sortOrder: 0,
      },
    ]);
    const submittedAt = new Date(recoveryTime.getTime() + 1_000);
    const closure = new Date(recoveryTime.getTime() + 2_000);
    const expiry = new Date(recoveryTime.getTime() + 30 * 86_400_000).toISOString();
    const submittedToken = 's'.repeat(43);
    const makeCopy = async (format: 1 | 2) => {
      const copy = await recoverySnapshot(format);
      copy.tables.clients!.push({
        ...copy.tables.clients![0]!,
        id: deletedClientId,
        email: 'deleted@example.invalid',
      });
      for (const [id, client, token] of [
        [submittedInvite, recoveryClientId, submittedToken],
        [pendingInvite, recoveryClientId, 'p'.repeat(43)],
        [deletedInvite, deletedClientId, 'd'.repeat(43)],
      ] as const) {
        copy.tables.questionnaire_invites!.push({
          id,
          client_id: client,
          token_hash: await sha256(token),
          questions_snapshot: questions,
          sent_at: recoveryTime.toISOString(),
          expires_at: expiry,
          submitted_at: null,
        });
      }
      return copy;
    };
    // Install the live fixture directly. Each invite is still pending at capture.
    const legacy = await makeCopy(1);
    const columns = (await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>())
      .results;
    const live = columns.some(({ name }) => name === 'shoot_type') ? legacy : await makeCopy(2);
    for (const table of ['clients', 'questionnaire_invites'] as const) {
      for (const row of live.tables[table]!) {
        const keys = Object.keys(row);
        await env.DB.prepare(
          `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
        )
          .bind(...Object.values(row))
          .run();
      }
    }
    await putRecoverySnapshot(version === 1 ? legacy : await makeCopy(2));
    let current = submittedAt;
    const provider = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected provider request'));
    const app = createApp({ now: () => current, fetch: provider });
    const submit = () =>
      app.request(
        `/questionnaire/${submittedToken}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: { [questionId]: 'Synthetic studio' } }),
        },
        env,
      );
    expect((await submit()).status).toBe(201);
    await deleteClient(env, deletedClientId, closure, 'owner@example.invalid', 'recovery-fixture');
    current = closure;
    await restoreBackup(env, recoveryKey, closure);
    await restoreBackup(env, recoveryKey, closure);
    await reopenAfterRestore(env);
    const detail = await app.request(
      `/admin/clients/${recoveryClientId}`,
      { headers: await ownerHeaders(env, current) },
      env,
    );
    expect(detail.status).toBe(200);
    const { questionnaires } = (await detail.json()) as {
      questionnaires: {
        id: string;
        status: string;
        expiresAt: string;
        submittedAt: string | null;
        answers: Record<string, string> | null;
      }[];
    };
    const submitted = questionnaires.filter(({ id }) => id === submittedInvite);
    expect(submitted).toHaveLength(1);
    expect.soft(submitted[0]!.status).toBe('submitted');
    expect.soft(submitted[0]!.submittedAt).toBe(submittedAt.toISOString());
    expect.soft(submitted[0]!.answers?.[questionId] === 'Synthetic studio').toBe(true);
    expect(questionnaires.find(({ id }) => id === pendingInvite)).toMatchObject({
      status: 'pending',
      expiresAt: expiry,
      answers: null,
    });
    expect(
      await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(deletedClientId).first(),
    ).toBeNull();
    expect(
      await env.DB.prepare('SELECT id FROM questionnaire_invites WHERE id=?')
        .bind(deletedInvite)
        .first(),
    ).toBeNull();
    expect((await submit()).status).toBe(409);
    expect(provider).toHaveBeenCalledTimes(0);
  },
);

test('private rehearsal exercises recovery and returns assertions without client payloads', async () => {
  for (const action of [
    'seed',
    'backup',
    'delete',
    'restore',
    'unsafe',
    'retention',
    'retry',
    'healthy',
    'checklist-proof',
  ]) {
    const response = await rehearsal.fetch(
      new Request(`https://recovery.invalid/${action}`, { method: 'POST' }),
      env,
    );
    const result = await response.text();
    expect(response.status, `${action}: ${result}`).toBe(200);
    expect(JSON.parse(result), action).toMatchObject({ ok: true, action });
    if (action === 'seed') {
      for (const table of [
        'client_checklist_state',
        'client_emails',
        'questionnaire_invites',
        'questionnaire_responses',
      ])
        expect(
          (
            await env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{
              count: number;
            }>()
          )?.count,
          table,
        ).toBe(2);
    }
    expect(result).not.toContain('@');
    expect(result).not.toContain('backups/');
  }
});

test('rehearsal rejects unknown actions and mutation via GET', async () => {
  expect((await rehearsal.fetch(new Request('https://recovery.invalid/seed'), env)).status).toBe(
    404,
  );
  expect(
    (await rehearsal.fetch(new Request('https://recovery.invalid/sql', { method: 'POST' }), env))
      .status,
  ).toBe(404);
});

test('provider rollback reconciliation keeps deleted data offline until the independent ledger is replayed', async () => {
  for (const action of ['seed', 'backup', 'provider-delete']) {
    const response = await rehearsal.fetch(
      new Request(`https://recovery.invalid/${action}`, { method: 'POST' }),
      env,
    );
    expect(response.status, action).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, action });
  }
  // Local simulation of D1 Time Travel; a separate remote command supplies the live proof.
  await env.DB.prepare(
    "INSERT INTO clients(id,first_name,last_name,email,shoot_type) VALUES ('01K00000000000000000000002','Synthetic','Retained','retained@example.invalid','family')",
  ).run();
  const response = await rehearsal.fetch(
    new Request('https://recovery.invalid/provider-reconcile', { method: 'POST' }),
    env,
  );
  expect(await response.json()).toMatchObject({ ok: true, action: 'provider-reconcile' });
  expect(
    await env.DB.prepare("SELECT id FROM clients WHERE id='01K00000000000000000000002'").first(),
  ).toBeNull();
});
