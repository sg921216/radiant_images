import type { OwnerSessionShare, SessionDetailsInput, SessionShareInput } from '@radiant/shared';
import { sessionSharingEnabled, type Env } from '../env';
import { ApiFault } from '../middleware/validate';
import { hmac, sha256 } from './crypto';
import { auditedMutation } from './mutation';
import type { AuditEvent } from './audit';

export const sessionGeneration = (env: Env) => hmac(env.AUTH_KEY, 'session-sharing:generation');
export const recipientDigest = (env: Env, email: string) =>
  hmac(env.AUTH_KEY, 'session-sharing:recipient:' + email.trim().toLowerCase());
const linkToken = (env: Env, id: string) => hmac(env.AUTH_KEY, 'session-sharing:link:' + id);
const changed = () =>
  new ApiFault(409, 'session_share_changed', 'Review the current sharing details before saving.');

// Both fields can match on the same other client. Count clients, once each.
const otherCount = `(SELECT count(*) FROM clients other
  LEFT JOIN client_session_details d2 ON d2.client_id=other.id
  WHERE other.id<>c.id AND (lower(trim(other.email))=lower(trim(coalesce(d.recipient_email,c.email)))
  OR lower(trim(d2.recipient_email))=lower(trim(coalesce(d.recipient_email,c.email)))))`;
const fromClient = 'FROM clients c LEFT JOIN client_session_details d ON d.client_id=c.id';

export async function ownerShare(env: Env, id: string): Promise<OwnerSessionShare> {
  const row = await env.DB.prepare(
    `SELECT c.sharing_revision AS sharingRevision,
    coalesce(d.recipient_email,c.email) AS verificationAddress, d.recipient_email IS NOT NULL AS separate,
    coalesce(d.client_message,'') AS message, ${otherCount} AS otherClientCount,
    l.id AS link, l.generation_id AS generation, l.retired_at AS retired
    ${fromClient} LEFT JOIN client_session_links l ON l.client_id=c.id WHERE c.id=?`,
  )
    .bind(id)
    .first<{
      sharingRevision: string;
      verificationAddress: string;
      separate: number;
      message: string;
      otherClientCount: number;
      link: string | null;
      generation: string | null;
      retired: string | null;
    }>();
  if (!row) throw new ApiFault(404, 'not_found', 'Client not found.');
  const { link, generation, retired, separate, ...details } = row;
  const linkState = !link
    ? 'private'
    : retired || generation !== (await sessionGeneration(env))
      ? 'replacement_required'
      : 'shared';
  const sharingEnabled = sessionSharingEnabled(env);
  const shareUrl =
    link && sharingEnabled && linkState === 'shared'
      ? new URL('/s/' + (await linkToken(env, link)), env.WEB_ORIGIN).href
      : null;
  return {
    ...details,
    usesSeparateAddress: Boolean(separate),
    linkState,
    sharingEnabled,
    shareUrl,
  };
}

type OwnerAction = Pick<AuditEvent, 'actor' | 'requestId'>;
async function commitChange(
  env: Env,
  id: string,
  expected: string,
  event: OwnerAction,
  action: string,
  guard: string,
  guardArgs: (string | number)[],
  write: (revision: string) => D1PreparedStatement[],
) {
  const revision = crypto.randomUUID().replaceAll('-', '');
  const accepted = await auditedMutation(
    env.DB,
    [
      env.DB.prepare(
        'UPDATE clients SET sharing_revision=? WHERE id=? AND sharing_revision=? ' + guard,
      ).bind(revision, id, expected, ...guardArgs),
    ],
    { ...event, action, entityType: 'client', entityId: id, outcome: 'ok' },
    {
      skipUnchanged: true,
      after: write(revision),
    },
  );
  if (!accepted) throw changed();
}
const won = 'EXISTS(SELECT 1 FROM clients WHERE id=? AND sharing_revision=?)';
function deleteLink(env: Env, id: string, revision: string) {
  return env.DB.prepare(`DELETE FROM client_session_links WHERE client_id=? AND ${won}`).bind(
    id,
    id,
    revision,
  );
}

export async function saveSessionDetails(
  env: Env,
  id: string,
  input: SessionDetailsInput,
  event: OwnerAction,
  at: Date,
) {
  const current = await ownerShare(env, id);
  if (current.sharingRevision !== input.expectedRevision) throw changed();
  const previous = current.usesSeparateAddress ? current.verificationAddress : null;
  if (previous === input.recipientEmail && current.message === input.message)
    return { share: current, linkClosed: false };
  const close = previous?.toLowerCase() !== input.recipientEmail?.toLowerCase();
  await commitChange(
    env,
    id,
    input.expectedRevision,
    event,
    'session.details_saved',
    '',
    [],
    (revision) => [
      env.DB.prepare(
        `INSERT INTO client_session_details(client_id,client_message,recipient_email,updated_at)
      SELECT ?,?,?,? WHERE ${won} ON CONFLICT(client_id) DO UPDATE SET client_message=excluded.client_message,
      recipient_email=excluded.recipient_email, updated_at=excluded.updated_at`,
      ).bind(id, input.message, input.recipientEmail, at.toISOString(), id, revision),
      ...(close ? [deleteLink(env, id, revision)] : []),
    ],
  );
  return { share: await ownerShare(env, id), linkClosed: close && current.linkState === 'shared' };
}

export async function setSessionShare(
  env: Env,
  id: string,
  input: SessionShareInput,
  event: OwnerAction,
  at: Date,
) {
  const current = await ownerShare(env, id);
  if (input.shared && !current.sharingEnabled)
    throw new ApiFault(409, 'session_sharing_off', 'Session sharing is currently off.');
  if (current.sharingRevision !== input.expectedRevision) throw changed();
  if (!input.shared) {
    if (current.linkState === 'private') return current;
    await commitChange(
      env,
      id,
      input.expectedRevision,
      event,
      'session.revoked',
      '',
      [],
      (revision) => [deleteLink(env, id, revision)],
    );
  } else {
    if (input.confirmedAddress.toLowerCase() !== current.verificationAddress.toLowerCase())
      throw new ApiFault(
        409,
        'verification_address_changed',
        'Review and confirm the current verification address.',
      );
    if (current.linkState === 'shared') return current;
    const link = crypto.randomUUID();
    const [generation, tokenHash, recipientHash] = await Promise.all([
      sessionGeneration(env),
      linkToken(env, link).then(sha256),
      recipientDigest(env, current.verificationAddress),
    ]);
    const guard = `AND EXISTS(SELECT 1 ${fromClient} WHERE c.id=clients.id
      AND lower(trim(coalesce(d.recipient_email,c.email)))=lower(trim(?)) AND ${otherCount}=?)`;
    await commitChange(
      env,
      id,
      input.expectedRevision,
      event,
      'session.shared',
      guard,
      [input.confirmedAddress, input.reviewedOtherClientCount],
      (revision) => [
        deleteLink(env, id, revision),
        env.DB.prepare(
          `INSERT INTO client_session_links(id,client_id,generation_id,token_hash,recipient_hash,created_at)
        SELECT ?,?,?,?,?,? WHERE ${won}`,
        ).bind(link, id, generation, tokenHash, recipientHash, at.toISOString(), id, revision),
      ],
    );
  }
  return ownerShare(env, id);
}

// The release operator calls this with admissions closed and the outgoing generation recorded.
export async function retireSessionGeneration(db: D1Database, generation: string, at: Date) {
  if (!generation.trim()) throw new Error('Missing outgoing session generation');
  const active = 'FROM client_session_links WHERE generation_id=? AND retired_at IS NULL';
  const links = `SELECT id ${active}`;
  const [, , , retired] = await db.batch([
    db.prepare(`DELETE FROM client_session_codes WHERE link_id IN (${links})`).bind(generation),
    db.prepare(`DELETE FROM client_session_grants WHERE link_id IN (${links})`).bind(generation),
    db
      .prepare(
        `UPDATE clients SET sharing_revision=lower(hex(randomblob(16))) WHERE id IN (SELECT client_id ${active})`,
      )
      .bind(generation),
    db
      .prepare(
        `UPDATE client_session_links SET token_hash=NULL,recipient_hash=NULL,
      retired_at=?,send_times='[]',wrong_times='[]' WHERE generation_id=? AND retired_at IS NULL`,
      )
      .bind(at.toISOString(), generation),
  ]);
  return retired!.meta.changes;
}
