import {
  answersSchema,
  idSchema,
  OMITTED_QUESTIONNAIRE_LINK,
  questionnaireInviteSchema,
  questionsSchema,
} from '@radiant/shared';
import { z } from 'zod';
import { createApp } from '../src';
import type { Env } from '../src/env';
import { sha256 } from '../src/services/crypto';

const fixture = z.strictObject({
  caseId: z.enum(['pending', 'submitted', 'expired', 'deleted']),
  clientId: idSchema,
  inviteId: idSchema,
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  questions: questionsSchema,
  answers: z.record(idSchema, z.string()),
  expiresAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
});
type Fixture = z.infer<typeof fixture>;
const mismatch = () =>
  Response.json({ ok: false, issue: 'questionnaire_mismatch' }, { status: 409 });

function matchesOwner(detail: unknown, expected: Fixture) {
  const result = z
    .object({
      id: idSchema,
      questionnaires: z.array(questionnaireInviteSchema),
      emails: z.array(
        z.object({
          questionnaireInviteId: idSchema.nullable(),
          body: z.string(),
          subject: z.string(),
        }),
      ),
    })
    .safeParse(detail);
  if (!result.success || result.data.id !== expected.clientId) return false;
  const invites = result.data.questionnaires.filter((row) => row.id === expected.inviteId);
  const history = result.data.emails.filter(
    (row) => row.questionnaireInviteId === expected.inviteId,
  );
  const invite = invites[0];
  if (invites.length !== 1 || !invite || history.length !== 1) return false;
  const message = history[0]!;
  const saved = invite.answers;
  return (
    invite.status === expected.caseId &&
    invite.submittedAt === expected.submittedAt &&
    invite.expiresAt === expected.expiresAt &&
    JSON.stringify(invite.questionsSnapshot) === JSON.stringify(expected.questions) &&
    message.body.includes(OMITTED_QUESTIONNAIRE_LINK) &&
    ![message.body, message.subject].some(
      (text) => text.includes('/q/') || text.includes(expected.token),
    ) &&
    (expected.caseId === 'submitted'
      ? saved !== null &&
        Object.keys(saved).length === Object.keys(expected.answers).length &&
        Object.entries(expected.answers).every(([key, answer]) => saved[key] === answer)
      : saved === null)
  );
}

// Actual application calls stay inside the private Worker. Only this fixed outer URL is routable.
async function check(
  request: Request,
  env: Env & {
    REHEARSAL_TARGET?: string;
    REHEARSAL_RUN?: string;
  },
) {
  if (
    new URL(request.url).pathname !== '/questionnaire-check' ||
    request.method !== 'POST' ||
    env.REHEARSAL_TARGET !== 'disposable-recovery' ||
    !env.REHEARSAL_RUN
  )
    return new Response(null, { status: 404 });
  if (request.headers.get('X-Rehearsal-Run') !== env.REHEARSAL_RUN)
    return new Response(null, { status: 409 });
  const parsed = fixture.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const sample = parsed.data;
  if (
    (sample.caseId === 'submitted') !== (sample.submittedAt !== null) ||
    !answersSchema(sample.questions).safeParse(sample.answers).success
  )
    return new Response(null, { status: 400 });

  const now = new Date();
  let providerCalls = 0;
  const app = createApp({
    now: () => now,
    fetch: async () => {
      providerCalls++;
      throw new Error('External provider disabled for questionnaire rehearsal');
    },
  });
  const owner = () =>
    app.request(
      '/admin/clients/' + sample.clientId,
      {
        headers: { Authorization: request.headers.get('Authorization') ?? '' },
      },
      env,
    );
  const before = await owner();
  if (before.status === 401 || before.status === 403)
    return new Response(null, { status: before.status });
  const deleted = sample.caseId === 'deleted';
  if (
    before.status !== (deleted ? 404 : 200) ||
    (!deleted && !matchesOwner(await before.json(), sample))
  )
    return mismatch();
  const row = await env.DB.prepare(
    'SELECT id,client_id FROM questionnaire_invites WHERE token_hash=?',
  )
    .bind(await sha256(sample.token))
    .first<{ id: string; client_id: string }>();
  if (deleted ? row !== null : row?.id !== sample.inviteId || row.client_id !== sample.clientId)
    return mismatch();
  const path = '/questionnaire/' + sample.token;
  const page = await app.request(path, {}, env);
  if (page.status !== (deleted ? 404 : 200)) return mismatch();
  if (!deleted) {
    const publicView = await page.json<{ status: string; questions: unknown }>();
    const questions = questionsSchema.safeParse(publicView.questions);
    if (
      publicView.status !== sample.caseId ||
      !questions.success ||
      JSON.stringify(questions.data) !==
        JSON.stringify(sample.caseId === 'pending' ? sample.questions : [])
    )
      return mismatch();
  }
  const submit = () =>
    app.request(
      path,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: sample.answers }),
      },
      env,
    );
  const pending = sample.caseId === 'pending';
  if (pending && (await submit()).status !== 201) return mismatch();
  const refusal = await submit();
  const error = await refusal.json<{ error?: { code?: string } }>();
  if (
    refusal.status !== (deleted ? 404 : 409) ||
    error.error?.code !== (deleted ? 'not_found' : 'questionnaire_closed')
  )
    return mismatch();
  const after = await owner();
  const expected: Fixture = pending
    ? { ...sample, caseId: 'submitted', submittedAt: now.toISOString() }
    : sample;
  if (
    after.status !== (deleted ? 404 : 200) ||
    (!deleted && !matchesOwner(await after.json(), expected)) ||
    providerCalls !== 0
  )
    return mismatch();
  return Response.json({ ok: true, caseId: sample.caseId });
}

export default {
  async fetch(request: Request, env: Parameters<typeof check>[1]) {
    try {
      return await check(request, env);
    } catch {
      return Response.json({ ok: false, issue: 'questionnaire_check_failed' }, { status: 500 });
    }
  },
};
