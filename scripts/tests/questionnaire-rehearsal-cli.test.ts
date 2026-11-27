import { afterEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
  input: JSON.stringify({ caseId: 'submitted', ownerToken: 'x'.repeat(43), token: 'z'.repeat(43) }),
  records: [] as string[],
}));
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: (fd: number) => (fd === 0 ? state.input : fs.readFileSync(fd)),
    appendFileSync: (_file: string, record: string) => state.records.push(record),
  };
});
const originalArgs = process.argv;
const originalExit = process.exitCode;
afterEach(() => {
  process.argv = originalArgs;
  process.exitCode = originalExit;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  state.records.length = 0;
});

test.each([true, false])(
  'the operator records only the matched questionnaire result (match %s)',
  async (match) => {
    vi.resetModules();
    process.argv = ['node', 'run.ts', 'questionnaire-check'];
    vi.stubEnv('RI_RECOVERY_RUN', '20261126-aa0001');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      expect(url).toBe('http://127.0.0.1:8797/questionnaire-check');
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer ' + 'x'.repeat(43));
      expect(JSON.parse(String(init.body))).toEqual({ caseId: 'submitted', token: 'z'.repeat(43) });
      return Response.json(
        match
          ? { ok: true, caseId: 'submitted' }
          : { ok: true, caseId: 'pending', privateDetails: 'z'.repeat(43) },
      );
    });
    await import('../cloudflare-recovery-rehearsal/run');
    expect(state.records).toHaveLength(1);
    expect(JSON.parse(state.records[0]!)).toEqual({
      at: expect.any(String),
      action: 'questionnaire-check',
      result: { caseId: 'submitted', ok: match, status: 200 },
    });
    expect(log.mock.calls).toEqual([[state.records[0]!.trimEnd()]]);
    if (!match) expect(process.exitCode).toBe(1);
  },
);
