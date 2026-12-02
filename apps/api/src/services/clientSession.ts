import { ulid } from 'ulid';
import { sessionSharingEnabled, type Env } from '../env';
import { ApiFault } from '../middleware/validate';
import { hmac, randomToken, sha256 } from './crypto';
import type { ClientSummary } from '@radiant/shared';
import { sendEmail } from './email';
import type { Runtime } from './runtime';
import { sessionGeneration, recipientDigest } from './sessionShare';
import { historyRepairStatements } from './verificationHistory';
import { fallbackAudit } from './audit';

const minute = 60_000;
export const unavailable = () => new ApiFault(404, 'not_available', 'This page is not available.');
const uncertain = () =>
  new ApiFault(
    504,
    'email_outcome_unknown',
    'Check for the message before requesting a new code.',
    undefined,
    false,
  );
export class SessionLimit extends ApiFault {
  constructor(readonly seconds: number) {
    super(429, 'rate_limited', 'Please wait before trying again.');
  }
}
const linkFrom = `FROM client_session_links l JOIN clients c ON c.id=l.client_id
  LEFT JOIN client_session_details d ON d.client_id=c.id`;
const addressSql = 'coalesce(d.recipient_email,c.email)';
async function activeLink(env: Env, token: string) {
  if (!sessionSharingEnabled(env)) throw unavailable();
  const [hash, generation] = await Promise.all([sha256(token), sessionGeneration(env)]);
  const row = await env.DB.prepare(
    `SELECT l.id,l.client_id,l.recipient_hash,l.send_times, c.first_name,
    ${addressSql} AS email, (SELECT sender_address FROM site_config WHERE id=1) AS sender
    ${linkFrom} WHERE l.token_hash=? AND l.generation_id=? AND l.retired_at IS NULL`,
  )
    .bind(hash, generation)
    .first<{
      id: string;
      client_id: string;
      recipient_hash: string;
      email: string;
      first_name: string;
      sender: string;
      send_times: string;
    }>();
  if (!row || (await recipientDigest(env, row.email)) !== row.recipient_hash) throw unavailable();
  return row;
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => alphabet[x & 31]).join('');
}
const codeDigest = (env: Env, id: string, code: string) =>
  hmac(env.AUTH_KEY, 'session-sharing:code:' + id + ':' + code);

export async function requestSessionCode(
  env: Env,
  runtime: Runtime,
  token: string,
  now: Date,
  networkWait = 0,
) {
  const issuance = env.trialIssuanceId ?? ulid();
  const code = newCode();
  const db = env.DB;
  let link;
  for (;;) {
    link = await activeLink(env, token);
    const times = (JSON.parse(link.send_times) as number[]).filter(
      (t) => t > now.getTime() - 1440 * minute,
    );
    const deadline = Math.max(
      0,
      (times.at(-1) ?? -Infinity) + minute,
      times.length >= 5 ? times[0]! + 1440 * minute : 0,
    );
    const wait = Math.max(networkWait, Math.ceil((deadline - now.getTime()) / 1000));
    if (wait > 0) throw new SessionLimit(wait);
    const hash = await codeDigest(env, link.id, code);
    const reserved = await db.batch([
      db
        .prepare(
          `UPDATE client_session_links SET send_times=? WHERE id=? AND retired_at IS NULL AND send_times=?`,
        )
        .bind(JSON.stringify([...times, now.getTime()]), link.id, link.send_times),
      db
        .prepare(
          `INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at)
      SELECT ?,?,?,?,? WHERE changes()>0 ON CONFLICT(link_id) DO UPDATE SET issuance_id=excluded.issuance_id,
      code_hash=excluded.code_hash,requested_at=excluded.requested_at,expires_at=excluded.expires_at,used_at=NULL`,
        )
        .bind(
          link.id,
          issuance,
          hash,
          now.toISOString(),
          new Date(now.getTime() + 15 * minute).toISOString(),
        ),
      db
        .prepare(
          `INSERT INTO verification_history_receipts(issuance_id,client_id,reserved_at)
      SELECT ?,?,? WHERE changes()>0`,
        )
        .bind(issuance, link.client_id, now.toISOString()),
    ]);
    if (reserved[0]!.meta.changes) break;
  }
  const outcome = await sendEmail(env, runtime, {
    from: link.sender,
    replyTo: link.sender,
    to: link.email,
    subject: 'Session verification',
    body: `Hello ${link.first_name},\n\nYour verification code is ${code.slice(0, 4)}-${code.slice(4)}. Enter it on the session page within 15 minutes.`,
  });
  if (outcome.kind === 'not_sent') {
    await db.batch([
      db.prepare('DELETE FROM client_session_codes WHERE issuance_id=?').bind(issuance),
      db.prepare('DELETE FROM verification_history_receipts WHERE issuance_id=?').bind(issuance),
    ]);
    throw new ApiFault(
      502,
      'email_not_sent',
      'The code could not be sent. Request a new code when allowed.',
      undefined,
      true,
    );
  }
  if (outcome.kind === 'unknown') throw uncertain();
  try {
    const acceptedAt = await (runtime.proofTime?.() ?? runtime.now());
    const receipt = await db
      .prepare(
        'UPDATE verification_history_receipts SET accepted_at=?,gmail_message_id=? WHERE issuance_id=?',
      )
      .bind(acceptedAt.toISOString(), outcome.providerId, issuance)
      .run();
    if (!receipt.meta.changes) throw uncertain();
  } catch {
    throw uncertain();
  }
  try {
    await db.batch(historyRepairStatements(db));
  } catch {
    fallbackAudit(
      { action: 'delivery.history', outcome: 'error', requestId: crypto.randomUUID() },
      'history_pending',
    );
  }
  return { status: 'code_requested' } as const;
}

type Link = Awaited<ReturnType<typeof activeLink>>;
// Recheck the same immutable link and its effective recipient in the statement that releases fields.
const authorized = `l.id=? AND l.retired_at IS NULL AND l.recipient_hash=? AND lower(trim(${addressSql}))=?`;
const linkArgs = (link: Link) => [link.id, link.recipient_hash, link.email.trim().toLowerCase()];
const projected = (env: Env, link: Link, grantHash: string, now: Date) =>
  env.DB.prepare(
    `SELECT c.first_name AS firstName, category.name AS sessionType, c.session_date AS sessionDate,
    coalesce(d.client_message,'') AS message, g.expires_at AS expiresAt
    ${linkFrom} JOIN categories category ON category.id=c.session_type_id
    JOIN client_session_grants g ON g.link_id=l.id WHERE ${authorized} AND g.grant_hash=? AND g.expires_at>?`,
  ).bind(...linkArgs(link), grantHash, now.toISOString());
type Projection = ClientSummary & { expiresAt: string };
function verified(row: Projection, now: Date) {
  const { expiresAt, ...summary } = row;
  return { status: 'verified' as const, summary, expiresAt, serverNow: now.toISOString() };
}
export async function viewSession(
  env: Env,
  token: string,
  rememberedAccess: string | undefined,
  now: Date,
) {
  const link = await activeLink(env, token);
  if (rememberedAccess) {
    const row = await projected(env, link, await sha256(rememberedAccess), now).first<Projection>();
    if (row) return verified(row, now);
    await activeLink(env, token);
  }
  return { status: 'verification_required' } as const;
}
export const verificationFailed = () =>
  new ApiFault(400, 'verification_failed', 'The code could not be verified.');
export async function verifySession(env: Env, token: string, code: string, now: Date) {
  const link = await activeLink(env, token);
  const access = randomToken();
  const [grantHash, digest] = await Promise.all([
    sha256(access),
    codeDigest(env, link.id, code.toUpperCase().replace('-', '')),
  ]);
  const until = new Date(now.getTime() + 30 * 86400000).toISOString();
  const cutoff = now.getTime() - 10 * minute;
  const recent = 'SELECT value FROM json_each(l.wrong_times) WHERE value>?';
  const eligible = `SELECT l.id ${linkFrom} WHERE ${authorized} AND (SELECT count(*) FROM (${recent}))<10`;
  const args = [...linkArgs(link), cutoff];
  const db = env.DB;
  const [window, , , summary] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT (SELECT count(*) FROM (${recent})) AS n,
      (SELECT min(value) FROM (${recent})) AS oldest ${linkFrom} WHERE ${authorized}`,
      )
      .bind(cutoff, cutoff, ...linkArgs(link)),
    db
      .prepare(
        `UPDATE client_session_codes SET used_at=? WHERE link_id IN (${eligible}) AND code_hash=?
      AND used_at IS NULL AND expires_at>?`,
      )
      .bind(now.toISOString(), ...args, digest, now.toISOString()),
    db
      .prepare(
        'INSERT INTO client_session_grants(grant_hash,link_id,created_at,expires_at) SELECT ?,?,?,? WHERE changes()>0',
      )
      .bind(grantHash, link.id, now.toISOString(), until),
    projected(env, link, grantHash, now),
    db
      .prepare(
        `UPDATE client_session_links AS l SET wrong_times=json_insert((SELECT json_group_array(value) FROM (${recent})),'$[#]',?)
      WHERE l.id IN (${eligible}) AND NOT EXISTS(SELECT 1 FROM client_session_grants WHERE grant_hash=?)`,
      )
      .bind(cutoff, now.getTime(), ...args, grantHash),
  ]);
  const admission = window!.results[0];
  if (!admission) throw unavailable();
  if (Number(admission.n) >= 10)
    throw new SessionLimit(Math.ceil((Number(admission.oldest) - cutoff) / 1000));
  const row = summary!.results[0];
  if (!row) throw verificationFailed();
  return { ...verified(row as Projection, now), rememberedAccess: access };
}
export async function forgetSession(env: Env, token: string, grant: string) {
  const [tokenHash, grantHash, generation] = await Promise.all([
    sha256(token),
    sha256(grant),
    sessionGeneration(env),
  ]);
  const [link] = await env.DB.batch([
    env.DB.prepare(
      'SELECT id FROM client_session_links WHERE token_hash=? AND generation_id=? AND retired_at IS NULL',
    ).bind(tokenHash, generation),
    env.DB.prepare(
      `DELETE FROM client_session_grants WHERE grant_hash=? AND link_id IN
      (SELECT id FROM client_session_links WHERE token_hash=? AND generation_id=? AND retired_at IS NULL)`,
    ).bind(grantHash, tokenHash, generation),
  ]);
  if (!sessionSharingEnabled(env) || !link!.results.length) throw unavailable();
}
