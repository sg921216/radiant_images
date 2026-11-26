import { z } from 'zod';
import { idSchema } from '@radiant/shared';
import type { Env } from '../env';
import type { Row, Tables, Version } from './backupFormat';
import { imageKeys } from './images';
import { sha256 } from './crypto';

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const approvals = z.strictObject({
  photos: z.record(idSchema, digest),
  testimonials: z.record(idSchema, digest),
});
type Approvals = z.infer<typeof approvals>;
const invitation = z.strictObject({
  fingerprint: digest,
  expiresAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
  answers: z.string().nullable(),
});
const invitations = z.record(idSchema, invitation);
const headSchema = z.strictObject({
  identity: digest,
  attempt: z.uuid(),
  closure: z.iso.datetime(),
  permissionHash: digest,
  questionnaireHash: digest,
});
export type RecoveryHead = z.infer<typeof headSchema>;
export const activeRecoveryKey = 'operations/restore-attempt.json';
export const privateSourcePrefix = 'restore-sources/';
const day = 86400000;
const emptyApprovals = (): Approvals => ({ photos: {}, testimonials: {} });
const questionSql = `SELECT i.id,i.client_id,i.token_hash,i.questions_snapshot,i.sent_at,i.expires_at,i.submitted_at,
 r.answers,r.submitted_at AS response_at FROM questionnaire_invites i LEFT JOIN questionnaire_responses r ON r.invite_id=i.id`;

function inviteFingerprint(row: Row) {
  return sha256(
    JSON.stringify([row.id, row.client_id, row.token_hash, row.questions_snapshot, row.sent_at]),
  );
}
function quoteDigest(row: Row) {
  return sha256(JSON.stringify([row.id, row.quote, row.attribution]));
}
async function assetDigest(env: Env, id: string, allowPrivateCopy: boolean) {
  const parts: string[] = [];
  for (const key of imageKeys(idSchema.parse(id))) {
    let object = await env.MEDIA.get(key);
    if (!object && allowPrivateCopy) {
      const name = key.startsWith('originals/') ? 'original' : key.split('/').at(-1);
      object = await env.RECOVERY.get(`media-recovery/${id}/${name}`);
    }
    if (!object) return null;
    const bytes = await crypto.subtle.digest('SHA-256', await object.arrayBuffer());
    parts.push(
      Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    );
  }
  return sha256(JSON.stringify(parts));
}
async function currentApprovals(env: Env, version: Version) {
  const result = emptyApprovals();
  const photos = await env.DB.prepare('SELECT id FROM gallery_images').all<{ id: string }>();
  for (const { id } of photos.results) {
    const hash = await assetDigest(env, id, false);
    if (hash) result.photos[id] = hash;
  }
  if (version === 2) {
    const quotes = await env.DB.prepare('SELECT id,quote,attribution FROM testimonials').all<Row>();
    for (const row of quotes.results) result.testimonials[String(row.id)] = await quoteDigest(row);
  }
  return result;
}
async function currentInvitations(env: Env) {
  const result: z.infer<typeof invitations> = {};
  const rows = await env.DB.prepare(questionSql)
    .all<Row>()
    .catch(() => null);
  if (!rows) return result;
  for (const row of rows.results) {
    if (
      row.submitted_at !== row.response_at ||
      (row.answers === null) !== (row.submitted_at === null)
    )
      throw new Error('recovery_questionnaire_conflict');
    result[String(row.id)] = invitation.parse({
      fingerprint: await inviteFingerprint(row),
      expiresAt: row.expires_at,
      submittedAt: row.submitted_at,
      answers: row.answers,
    });
  }
  return result;
}
export async function pinRecovery(
  env: Env,
  identity: string,
  closure: Date,
  version: Version,
  live: boolean,
) {
  const attempt = crypto.randomUUID();
  const head = {
    identity,
    attempt,
    closure: closure.toISOString(),
    permissionHash: '',
    questionnaireHash: '',
  };
  const permissions = live
    ? await currentApprovals(env, version).catch(() => emptyApprovals())
    : emptyApprovals();
  const questions = live ? await currentInvitations(env) : {};
  const metadata = {
    createdAt: head.closure,
    expiresAt: new Date(closure.getTime() + 28 * day).toISOString(),
  };
  async function store(name: string, value: unknown) {
    const text = JSON.stringify({ attempt, identity, closure: head.closure, value });
    const key = privateSourcePrefix + attempt + '/' + name;
    await env.RECOVERY.put(key, text, { customMetadata: metadata });
    const copy = await env.RECOVERY.get(key);
    if (!copy || (await copy.text()) !== text) throw new Error('recovery_source_unverified');
    return sha256(text);
  }
  head.permissionHash = await store('permissions', permissions);
  head.questionnaireHash = await store('questionnaires', questions);
  await env.RECOVERY.put(activeRecoveryKey, JSON.stringify(head));
  return head;
}
// Record the first closure even when the supplied envelope later fails validation.
const opening = z.strictObject({ phase: z.literal('closed'), closure: z.iso.datetime() });
export async function beginRecovery(env: Env, closure: Date) {
  await env.RECOVERY.put(
    activeRecoveryKey,
    JSON.stringify({ phase: 'closed', closure: closure.toISOString() }),
  );
}
export async function readRecoveryState(env: Env) {
  const object = await env.RECOVERY.get(activeRecoveryKey);
  if (!object) return null;
  return z.union([headSchema, opening]).parse(await object.json());
}
export async function readRecoveryHead(env: Env) {
  const state = await readRecoveryState(env);
  return state && 'attempt' in state ? state : null;
}
async function source<T>(
  env: Env,
  head: RecoveryHead,
  name: string,
  hash: string,
  schema: z.ZodType<T>,
) {
  const object = await env.RECOVERY.get(privateSourcePrefix + head.attempt + '/' + name);
  if (!object) return null;
  const text = await object.text();
  if ((await sha256(text)) !== hash) return null;
  const record = z
    .strictObject({
      attempt: z.literal(head.attempt),
      identity: z.literal(head.identity),
      closure: z.literal(head.closure),
      value: schema,
    })
    .safeParse(JSON.parse(text));
  return record.success ? record.data.value : null;
}
export async function allowedPublication(
  env: Env,
  head: RecoveryHead,
  tables: Tables,
  allowPrivateCopy = true,
) {
  const allowed = await source(env, head, 'permissions', head.permissionHash, approvals).catch(
    () => null,
  );
  const photos: Row[] = [];
  for (const row of tables.gallery_images!) {
    const id = String(row.id);
    if (
      allowed?.photos[id] &&
      (await assetDigest(env, id, allowPrivateCopy)) === allowed.photos[id]
    )
      photos.push(row);
  }
  tables.gallery_images = photos;
  const home = tables.site_content?.[0];
  if (home && !photos.some((row) => row.id === home.hero_image_id)) home.hero_image_id = null;
  if (tables.testimonials) {
    const surviving: Row[] = [];
    for (const row of tables.testimonials) {
      if (allowed?.testimonials[String(row.id)] === (await quoteDigest(row))) surviving.push(row);
    }
    tables.testimonials = surviving;
  }
}
export async function reconcileInvitations(env: Env, head: RecoveryHead, tables: Tables) {
  const pinned = await source(
    env,
    head,
    'questionnaires',
    head.questionnaireHash,
    invitations,
  ).catch(() => null);
  const responses = new Map(tables.questionnaire_responses!.map((row) => [row.invite_id, row]));
  for (const row of tables.questionnaire_invites!) {
    const saved = responses.get(row.id);
    if ((saved?.submitted_at ?? null) !== row.submitted_at)
      throw new Error('recovery_questionnaire_conflict');
    const match = pinned?.[String(row.id)];
    const same = match?.fingerprint === (await inviteFingerprint(row));
    if (same && match.submittedAt && match.answers !== null) {
      if (saved && (saved.submitted_at !== match.submittedAt || saved.answers !== match.answers))
        throw new Error('recovery_questionnaire_conflict');
      row.submitted_at = match.submittedAt;
      responses.set(row.id, {
        invite_id: row.id!,
        submitted_at: match.submittedAt,
        answers: match.answers,
      });
    } else if (!saved && (!same || !match || match.expiresAt !== row.expires_at)) {
      row.expires_at = new Date(
        Math.min(Date.parse(String(row.expires_at)), Date.parse(head.closure)),
      ).toISOString();
    }
  }
  tables.questionnaire_responses = [...responses.values()];
}
