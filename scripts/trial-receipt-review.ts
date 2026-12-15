import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from '../packages/shared/src/validation';
import {
  type Comparison,
  reviewCases,
  type Profiles,
  type Start,
} from './private-browser/receipt-review';
import {
  hasInquiryReceipts,
  type Dispatch,
  type Receipt,
  type TrialPlan,
  TrialReadApprovalRequired,
} from './live-mail-trial';
import { privateTrialPort, trialPrefix } from './live-mail-trial-target';
import { type TesterTarget } from './live-mail-trial-tester';
import { trialStore } from './live-mail-trial-store';
import { TrialConfiguration, withTrialConfiguration } from './live-mail-trial-configuration';
import { trialLabels } from './private-browser/inquiry-cases';

export type ReviewState = {
  locked?: boolean;
  candidateId: string;
  startedAt: string;
  cases: { id: string; admittedAt: string; dispatch?: Dispatch; receipt?: Receipt }[];
};

type ReviewInput = ReviewState | { history: Start[]; recorded: number };

// Preview the existing qualification rule against copies. This module does not
// have an operator token, dispatch an inquiry or publish a receipt.
export function preview(state: ReviewInput, checks: (Comparison | null)[], now: number) {
  if ('history' in state) {
    return {
      ...reviewCases(state.history, checks, now),
      locked: true,
      ready: false,
      recorded: state.recorded,
    };
  }
  const pending = state.cases.filter((c) => !c.receipt && (!state.locked || c.dispatch));
  const report = reviewCases(
    pending.map((c) => ({ id: c.id, submitted: c.dispatch?.startedAt ?? null })),
    checks,
    now,
  );
  const cases = state.cases.map((c) => {
    if (c.receipt) return c;
    const result = checks.find((r) => r?.caseId === c.id);
    if (!result) return c;
    const {
      caseId,
      receivedAt,
      senderMatches,
      mailboxMatches,
      bodyMatches,
      subjectMatches,
      replyMatches,
    } = result;
    return {
      ...c,
      receipt: {
        caseId,
        receivedAt,
        senderMatches,
        mailboxMatches,
        fieldsMatch: bodyMatches && subjectMatches && replyMatches,
      },
    };
  });
  const ready =
    !state.locked &&
    report.ready &&
    hasInquiryReceipts({
      trial: 'T071',
      candidateId: state.candidateId,
      startedAt: state.startedAt,
      started: cases.length,
      finishedAt: new Date(now).toISOString(),
      cases,
    });
  return {
    ...report,
    ready,
    locked: !!state.locked,
    recorded: state.cases.filter((c) => c.receipt).length,
  };
}

const id = z.string().regex(/^t071-\d{8}-\d{2}$/);
const profile = z.string().regex(/^[a-f0-9]{64}$/);
const registration = z.object({
  approvedCases: z.array(id).length(10),
  approvedSenderProfile: profile,
  approvedDestinationProfile: profile,
  testerId: z.coerce.string(),
  trial: z.literal('T071'),
  target: z.literal('live-mail-trial'),
});
const input = z
  .array(
    z
      .strictObject({
        caseId: id,
        receivedAt: z.iso.datetime({ precision: 3 }),
        senderMatches: z.boolean(),
        mailboxMatches: z.boolean(),
        replyMatches: z.boolean(),
        bodyMatches: z.boolean(),
        fieldIssues: z.array(z.enum(trialLabels)).min(1).max(trialLabels.length).optional(),
        subjectMatches: z.boolean(),
      })
      .nullable(),
  )
  .max(20);

async function readTrial(
  env: TesterTarget,
  approved: z.infer<typeof registration>,
): Promise<ReviewState> {
  const store = trialStore(env.RECOVERY);
  const before = await store.read(trialPrefix + 'owner');
  const plan = await (
    await env.RECOVERY.get(trialPrefix + 'plans/' + env.TRIAL_RUN_ID + '.json')
  )?.json<TrialPlan>();
  if (
    !before ||
    !plan ||
    plan.runId !== env.TRIAL_RUN_ID ||
    plan.target !== approved.target ||
    plan.trial !== 'T071' ||
    plan.candidateId !== env.TRIAL_CANDIDATE_ID ||
    !isDeepStrictEqual(
      plan.cases.map((c) => c.id),
      approved.approvedCases,
    ) ||
    !plan.cases.every((c) => c.tester === approved.testerId && c.tester === env.TRIAL_TESTER_ID)
  )
    throw Error('Unverified plan');
  const claim = JSON.parse(before.value);
  const locked = claim?.phase === 'closing' && claim.failed === true;
  const readOnly = async (): Promise<never> => {
    throw Error('Read only');
  };
  // The local Wrangler bridge returns RPC thenables without Promise.catch.
  // Expose only the three reads needed by the existing candidate inspector.
  const port = privateTrialPort(
    {
      ...env,
      API_CONTROL: {
        version: async () => env.API_CONTROL.version(),
        profiles: async () => env.API_CONTROL.profiles(),
        inquirySharingMode: async (...args) => env.API_CONTROL.inquirySharingMode(...args),
        submit: readOnly,
        settled: readOnly,
      },
    },
    readOnly,
  );
  const live = await withTrialConfiguration(store, port).inspect(plan);
  if (
    !claim ||
    (!locked && (claim.phase !== 'active' || claim.failed !== false)) ||
    claim.runId !== plan.runId ||
    claim.trial !== plan.trial ||
    claim.candidateId !== plan.candidateId ||
    !isDeepStrictEqual(claim.roster, plan.cases) ||
    !isDeepStrictEqual(claim.artifacts, plan.artifacts) ||
    live.on ||
    live.candidateId !== plan.candidateId ||
    !isDeepStrictEqual(live.artifacts, plan.artifacts) ||
    !live.hold ||
    live.hold !== claim.hold ||
    live.destination !== claim.destination ||
    live.sender !== claim.sender ||
    live.sender !== approved.approvedSenderProfile ||
    live.destination !== approved.approvedDestinationProfile ||
    (await new TrialConfiguration(store).enabled()) ||
    (await store.read(trialPrefix + 'owner'))?.version !== before.version ||
    Object.keys(claim.cases).some((k) => !approved.approvedCases.includes(k))
  )
    throw Error('Trial state changed');
  return {
    locked,
    candidateId: plan.candidateId,
    startedAt: claim.startedAt,
    cases: approved.approvedCases.map((id) => {
      const c = claim.cases[id];
      return { id, admittedAt: c?.startedAt, dispatch: c?.dispatch, receipt: c?.receipt };
    }),
  };
}

export async function reviewServer(profiles: Profiles, read: () => Promise<ReviewInput>) {
  const { build } = await import('vite');
  const out = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: resolve('scripts/private-browser/review-page.ts'),
        name: 'ReceiptReview',
        formats: ['iife'],
      },
    },
  });
  const bundle = Array.isArray(out) ? out[0] : out;
  const chunk = bundle && 'output' in bundle ? bundle.output[0] : undefined;
  if (!chunk || chunk.type !== 'chunk') throw Error('Cannot build local review.');
  const page = readFileSync('scripts/private-browser/review.html', 'utf8');
  let checks: (Comparison | null)[] = [];
  let running: Promise<ReviewInput> | undefined;
  // A failed run can never reopen. Retain only its verified historical
  // dispatches in memory so local comparison survives owner sign-out.
  let stopped: ReviewInput | undefined;
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    const origin = 'http://' + host;
    function end(status: number, body = '', type = 'text/plain') {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      res.end(body);
    }
    // A link may open the empty review page from another site. All data
    // requests still need the same local origin and the review header.
    if (
      req.headers.host === host &&
      req.method === 'GET' &&
      req.url === '/' &&
      req.headers['sec-fetch-mode'] === 'navigate' &&
      req.headers['sec-fetch-dest'] === 'document'
    )
      return end(200, page, 'text/html');
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])
    )
      return end(403);
    if (req.method === 'GET' && req.url === '/') return end(200, page, 'text/html');
    if (req.method === 'GET' && req.url === '/review.js')
      return end(200, chunk.code, 'text/javascript');
    if (req.url !== '/review' || req.headers['x-local-review'] !== '1') return end(404);
    let next = checks;
    try {
      if (req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
          return end(403);
        let body = '';
        for await (const part of req) {
          body += part;
          if (body.length > 8192) return end(413);
        }
        const parsed = input.safeParse(JSON.parse(body));
        if (!parsed.success) return end(400);
        next = parsed.data;
      } else if (req.method !== 'GET') return end(405);
      running ??= (stopped ? Promise.resolve(stopped) : read()).finally(() => {
        running = undefined;
      });
      const state = await running;
      if ('history' in state || state.locked) stopped = state;
      const report = preview(state, next, Date.now());
      if (req.method === 'POST') checks = next;
      end(200, JSON.stringify({ profiles, checks: next, report }), 'application/json');
    } catch (error) {
      if (error instanceof TrialReadApprovalRequired) {
        // Keep local comparisons only. Return no trial data or claim of
        // readiness until the owner renews and the live read succeeds.
        if (req.method === 'POST') checks = next;
        return end(200, JSON.stringify({ profiles, checks, report: null }), 'application/json');
      }
      end(503, 'unavailable');
    }
  });
}

async function start() {
  const dir = resolve(process.env.TRIAL_REVIEW_DIR || '.wrangler/t071-approved');
  const approved = registration.parse(
    JSON.parse(readFileSync(join(dir, 'authorization.json'), 'utf8')),
  );
  const profiles = {
    sender: approved.approvedSenderProfile,
    destination: approved.approvedDestinationProfile,
  };
  if (process.argv.length > 2) {
    const [, , flag, path] = process.argv;
    if (flag !== '--history' || !path || process.argv.length !== 4)
      throw Error('Invalid arguments');
    const state = z
      .strictObject({
        recorded: z.number().int().min(0).max(10),
        history: z
          .array(z.strictObject({ id, submitted: z.iso.datetime({ precision: 3 }) }))
          .min(1)
          .max(10),
      })
      .parse(JSON.parse(readFileSync(path, 'utf8')));
    if (
      state.history.length + state.recorded > 10 ||
      new Set(state.history.map((row) => row.id)).size !== state.history.length ||
      state.history.some((row) => !approved.approvedCases.includes(row.id))
    )
      throw Error('Invalid history');
    const server = await reviewServer(profiles, async () => state);
    return server.listen(4274, '127.0.0.1', () =>
      console.log('Offline comparison only at http://127.0.0.1:4274/'),
    );
  }
  const configPath = join(dir, 'delegated/read-tester-status.jsonc');
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy<TesterTarget>({
    configPath,
    persist: false,
    remoteBindings: true,
    envFiles: [],
  });
  const server = await reviewServer(profiles, () => readTrial(proxy.env, approved));
  server.on('close', () => void proxy.dispose());
  server.listen(4274, '127.0.0.1', () =>
    console.log('Local inquiry review at http://127.0.0.1:4274/'),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  void start().catch(() => {
    console.error('Unable to start local receipt review.');
    process.exit(1);
  });
