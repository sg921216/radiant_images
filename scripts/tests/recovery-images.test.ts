import { expect, test } from 'vitest';
import fixture from '../../e2e/fixtures/recovered-publication.json' with { type: 'json' };
import { recoveryImages } from '../cloudflare-recovery-rehearsal/recovery-images';
import type { ReleaseStore } from '../release-owner';

const scope = {
  target: 'cutover-1',
  releaseId: 'restore-1',
  runId: 'run-1',
  restore: 'bookmark' as const,
  apiOrigin: 'https://rehearsal.example.invalid',
};
const opening = {
  target: scope.target,
  releaseId: scope.releaseId,
  apiOrigin: scope.apiOrigin,
  pauseId: 'pause-1',
  webVersion: 'web-1',
  apiVersion: 'api-1',
};

function harness(failure?: string) {
  const calls: Request[] = [];
  const rows = new Map<string, { value: string; version: string }>();
  const store: ReleaseStore = {
    async read(key) {
      return rows.get(key) ?? null;
    },
    async write(key, previous, value) {
      if ((rows.get(key)?.version ?? null) !== previous) return false;
      rows.set(key, { value, version: crypto.randomUUID() });
      return true;
    },
  };
  const read = async (req: Request) => {
    const after = calls.length >= 12;
    const hit = calls.length >= 6 && !after && failure !== 'cold';
    calls.push(req);
    const [, , id, size] = new URL(req.url).pathname.split('/');
    const { approved, withdrawn } = fixture.photos;
    const photo = id === approved.id ? approved : withdrawn;
    const variant = size as keyof typeof approved.webp;
    if (after && variant === 'card' && failure === 'network') throw Error('private detail');
    if (after && photo === withdrawn && !(failure === 'stale' && variant === 'full')) {
      if (failure === 'gateway') return new Response('private detail', { status: 404 });
      return Response.json({ error: { code: 'not_found', message: 'Missing' } }, { status: 404 });
    }
    const bytes = after && failure === 'wrong' ? withdrawn.webp[variant] : photo.webp[variant];
    return new Response(Buffer.from(bytes, 'base64'), {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control':
          after && failure === 'ttl' ? 'no-store' : 'public, max-age=20, must-revalidate',
        'CF-Cache-Status': hit ? 'HIT' : 'MISS',
        Age: hit ? '1' : '0',
        'X-Diagnostic': 'private detail',
      },
    });
  };
  const checks = (change = {}) => recoveryImages({ ...scope, ...change }, store, read);
  const receipt = () => JSON.parse([...rows.values()][0]!.value);
  return { calls, checks, receipt, rows };
}

test.each(['bookmark', 'backup'])(
  'the %s trial compares the first six original URLs once',
  async (restore) => {
    const { checks, calls, receipt } = harness();
    await checks({ restore }).warm();
    expect(calls).toHaveLength(12);
    const check = checks({ restore }).verifyRestoredImages;
    await check(opening);
    await expect(checks({ restore }).verifyRestoredImages(opening)).rejects.toThrow();
    expect(calls).toHaveLength(18);
    const expected = Object.values(fixture.photos).flatMap(({ id }) =>
      ['full', 'card', 'thumb'].map((size) => scope.apiOrigin + '/images/' + id + '/' + size),
    );
    expect(calls.map((req) => req.url)).toEqual([...expected, ...expected, ...expected]);
    for (const req of calls) {
      expect(req.method).toBe('GET');
      expect(req.redirect).toBe('manual');
      expect(req.cache).toBe('default');
      expect([...req.headers]).toEqual([]);
    }
    const { apiOrigin: _origin, ...publicIds } = opening;
    expect(receipt()).toMatchObject({ status: 'passed', opening: publicIds, restore });
    expect(receipt().results.map((result: { status: number }) => result.status)).toEqual([
      404, 404, 404, 200, 200, 200,
    ]);
    expect(JSON.stringify(receipt())).not.toMatch(/private detail|UklGR|https:/);
  },
);

test.each(['stale', 'gateway', 'wrong', 'ttl', 'network'])(
  'recovery retains a failed %s observation without retries',
  async (failure) => {
    const { checks, calls, receipt } = harness(failure);
    await checks().warm();
    await expect(checks().verifyRestoredImages(opening)).rejects.toThrow(/derivative/);
    expect(receipt().status).toBe('failed');
    expect(receipt().results).toHaveLength(6);
    expect(JSON.stringify(receipt())).not.toMatch(/private detail|UklGR|https:/);
    await expect(checks().verifyRestoredImages(opening)).rejects.toThrow();
    await expect(checks().warm()).rejects.toThrow();
    expect(calls).toHaveLength(18);
  },
);

test('the rehearsal requires six warm controls and the matching target and release', async () => {
  const cold = harness('cold');
  await expect(cold.checks().warm()).rejects.toThrow(/cache/);
  await expect(cold.checks().verifyRestoredImages(opening)).rejects.toThrow();
  expect(cold.calls).toHaveLength(12);
  const { calls, checks } = harness();
  await checks().warm();
  for (const change of [{ target: 'other' }, { releaseId: 'other' }])
    await expect(checks().verifyRestoredImages({ ...opening, ...change })).rejects.toThrow();
  for (const change of [{ apiOrigin: 'https://another.example.invalid' }, { restore: 'backup' }])
    await expect(checks(change).verifyRestoredImages(opening)).rejects.toThrow();
  expect(calls).toHaveLength(12);
  const results = await Promise.allSettled([
    checks().verifyRestoredImages(opening),
    checks().verifyRestoredImages(opening),
  ]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(calls).toHaveLength(18);
});

test('an interrupted rehearsal cannot omit a warm control on restart', async () => {
  const { checks, calls, receipt, rows } = harness();
  await checks().warm();
  const record = receipt();
  record.repeat.pop();
  rows.get(checks().key)!.value = JSON.stringify(record);
  await expect(checks().verifyRestoredImages(opening)).rejects.toThrow();
  expect(calls).toHaveLength(12);
});

test('a different serving origin cannot consume the six first reads', async () => {
  const { checks, calls } = harness();
  await checks().warm();
  await expect(
    checks().verifyRestoredImages({ ...opening, apiOrigin: 'https://other.example.invalid' }),
  ).rejects.toThrow();
  expect(calls).toHaveLength(12);
  await checks().verifyRestoredImages(opening);
});
