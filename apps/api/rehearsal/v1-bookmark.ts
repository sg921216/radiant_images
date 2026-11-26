import { z } from 'zod';
import type { Env } from '../src/env';
import { prepareBookmark, reconcileBookmark } from '../src/services/backup';
import { databaseVersion, revisionColumns } from '../src/services/backupFormat';
import {
  deleteClient,
  ensureDeletionLedger,
  readDeletionLedger,
} from '../src/services/clientDeletion';
import { sha256 } from '../src/services/crypto';
import { proofTime, scopeKey, setClock } from '../../../scripts/private-browser/rehearsal-state';

const kept = '01K00000000000000000000081';
const removed = '01K00000000000000000000082';
const link = '01K00000000000000000000083';
const accepted = '01K00000000000000000000084';
const pending = '01K00000000000000000000085';
const deleted = '01K00000000000000000000086';
const message = 'Synthetic bookmark session details';
const bookmark = z.string().min(1).max(256);
const operation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('seed'), at: z.iso.datetime() }),
  z.strictObject({ action: z.literal('prepare'), bookmark }),
  z.strictObject({ action: z.literal('reconcile'), bookmark }),
]);
type Bindings = Env & { REHEARSAL_TARGET?: string; REHEARSAL_RUN?: string };
type State = {
  phase: 'seeded' | 'prepared' | 'observed' | 'verified';
  at: string;
  digest: string;
  revisions: Awaited<ReturnType<typeof revisions>>;
  bookmark?: string;
};
function requireFixture(value: unknown): asserts value {
  if (!value) throw new Error('Incomplete disposable bookmark fixture');
}
async function revisions(db: D1Database) {
  const sections = await db
    .prepare('SELECT ' + revisionColumns.join(',') + ' FROM site_content WHERE id=1')
    .first<Record<string, string>>();
  requireFixture(sections && revisionColumns.every((k) => typeof sections[k] === 'string'));
  const clients = (
    await db
      .prepare('SELECT id,sharing_revision FROM clients WHERE id<>? ORDER BY id')
      .bind(removed)
      .all<{ id: string; sharing_revision: string }>()
  ).results;
  requireFixture(clients.some((c) => c.id === kept));
  return { sections, clients };
}
async function fixtureDigest(db: D1Database, at: Date) {
  const [clients, details, links, codes, grants, receipts] = await db.batch([
    db.prepare('SELECT * FROM clients WHERE id IN (?,?) ORDER BY id').bind(kept, removed),
    db.prepare('SELECT * FROM client_session_details WHERE client_id=?').bind(kept),
    db.prepare('SELECT * FROM client_session_links WHERE id=?').bind(link),
    db
      .prepare(
        'SELECT * FROM client_session_codes WHERE link_id=? AND expires_at>? AND used_at IS NULL',
      )
      .bind(link, at.toISOString()),
    db
      .prepare('SELECT * FROM client_session_grants WHERE link_id=? AND expires_at>?')
      .bind(link, at.toISOString()),
    db
      .prepare(
        'SELECT * FROM verification_history_receipts WHERE client_id IN (?,?) ORDER BY issuance_id',
      )
      .bind(kept, removed),
  ]);
  const rows = [clients, details, links, codes, grants, receipts].map((v) => v!.results);
  requireFixture(rows.every((v, i) => v.length === [2, 1, 1, 1, 1, 3][i]));
  return sha256(JSON.stringify(rows));
}
async function seed(db: D1Database, at: Date) {
  const instant = at.toISOString();
  const photoType = '01K00000000000000000000003';
  const hash = () => sha256(crypto.randomUUID());
  await db.batch([
    ...[kept, removed].map((id, i) =>
      db
        .prepare(
          'INSERT INTO clients(id,first_name,last_name,email,session_type_id) VALUES (?,?,?,?,?)',
        )
        .bind(id, 'Synthetic', 'Bookmark', 'bookmark-' + i + '@example.invalid', photoType),
    ),
    db
      .prepare('INSERT INTO client_session_details(client_id,client_message) VALUES (?,?)')
      .bind(kept, message),
    db
      .prepare(
        'INSERT INTO client_session_links(id,client_id,generation_id,token_hash,recipient_hash,created_at) VALUES (?,?,?,?,?,?)',
      )
      .bind(link, kept, crypto.randomUUID(), await hash(), await hash(), instant),
    db
      .prepare(
        'INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at) VALUES (?,?,?,?,?)',
      )
      .bind(link, pending, await hash(), instant, new Date(at.getTime() + 900000).toISOString()),
    db
      .prepare(
        'INSERT INTO client_session_grants(grant_hash,link_id,created_at,expires_at) VALUES (?,?,?,?)',
      )
      .bind(await hash(), link, instant, new Date(at.getTime() + 30 * 86400000).toISOString()),
    ...[accepted, deleted, pending].map((id) =>
      db
        .prepare(
          'INSERT INTO verification_history_receipts(issuance_id,client_id,reserved_at,gmail_message_id,accepted_at) VALUES (?,?,?,?,?)',
        )
        .bind(
          id,
          id === deleted ? removed : kept,
          instant,
          id === pending ? null : 'synthetic-' + id,
          id === pending ? null : instant,
        ),
    ),
  ]);
}
async function verify(env: Env, previous: State) {
  const db = env.DB;
  const after = await revisions(db);
  requireFixture(
    revisionColumns.every((col) => after.sections[col] !== previous.revisions.sections[col]),
  );
  requireFixture(
    after.clients.length === previous.revisions.clients.length &&
      after.clients.every(
        (c, i) =>
          c.id === previous.revisions.clients[i]?.id &&
          c.sharing_revision !== previous.revisions.clients[i]?.sharing_revision,
      ),
  );
  for (const table of [
    'verification_history_receipts',
    'client_session_links',
    'client_session_grants',
    'client_session_codes',
  ])
    requireFixture(!(await db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').first()));
  requireFixture(!(await db.prepare('SELECT id FROM clients WHERE id=?').bind(removed).first()));
  requireFixture(
    (await db
      .prepare('SELECT client_message FROM client_session_details WHERE client_id=?')
      .bind(kept)
      .first<string>('client_message')) === message,
  );
  const { results } = await db
    .prepare(
      'SELECT id,client_id,subject,body,gmail_message_id,sent_at FROM client_emails WHERE client_id IN (?,?)',
    )
    .bind(kept, removed)
    .all();
  requireFixture(
    results.length === 1 &&
      results[0]?.id === accepted &&
      results[0]?.client_id === kept &&
      results[0]?.subject === 'Session verification' &&
      results[0]?.body === '[access code omitted]' &&
      results[0]?.gmail_message_id === 'synthetic-' + accepted &&
      results[0]?.sent_at === previous.at,
  );
}
export async function v1Bookmark(request: Request, env: Bindings) {
  if (
    request.method !== 'POST' ||
    env.REHEARSAL_TARGET !== 'disposable-recovery' ||
    !env.REHEARSAL_RUN
  )
    return new Response(null, { status: 404 });
  if (request.headers.get('X-Rehearsal-Run') !== env.REHEARSAL_RUN)
    return new Response(null, { status: 409 });
  const parsed = operation.safeParse(await request.json());
  if (!parsed.success) return new Response(null, { status: 400 });
  const input = parsed.data;
  const scope = { target: env.REHEARSAL_TARGET, run: env.REHEARSAL_RUN };
  const key = scopeKey(scope) + '/bookmark';
  const store = {
    get: async (k: string) => (await env.RECOVERY.get(k))?.text() ?? null,
    put: async (k: string, value: string) => {
      await env.RECOVERY.put(k, value);
    },
  };
  requireFixture((await databaseVersion(env.DB)) === 2);
  const object = await env.RECOVERY.get(key);
  let state = object ? await object.json<State>() : null;
  if (input.action === 'seed') {
    if (!state) {
      await ensureDeletionLedger(env);
      await setClock(scope, store, input.at);
      const at = await proofTime(scope, store);
      await seed(env.DB, at);
      state = {
        phase: 'seeded',
        at: at.toISOString(),
        digest: await fixtureDigest(env.DB, at),
        revisions: await revisions(env.DB),
      };
      await env.RECOVERY.put(key, JSON.stringify(state));
    }
    requireFixture(
      state.phase === 'seeded' &&
        state.at === input.at &&
        state.digest === (await fixtureDigest(env.DB, await proofTime(scope, store))),
    );
  } else {
    requireFixture(state);
    const at = await proofTime(scope, store);
    requireFixture(
      at.toISOString() === state.at && (!state.bookmark || state.bookmark === input.bookmark),
    );
    if (input.action === 'prepare') {
      requireFixture(state.phase === 'seeded' || state.phase === 'prepared');
      if (state.phase === 'seeded') {
        const ledger = await readDeletionLedger(env);
        if (!ledger.receipts.some((r) => r.clientId === removed)) {
          requireFixture(state.digest === (await fixtureDigest(env.DB, at)));
          await deleteClient(env, removed, at, 'owner@example.invalid', 'bookmark-fixture');
        }
        requireFixture(
          (await readDeletionLedger(env)).receipts.some((r) => r.clientId === removed),
        );
        await prepareBookmark(env, input.bookmark, at);
        state = { ...state, bookmark: input.bookmark, phase: 'prepared' };
        await env.RECOVERY.put(key, JSON.stringify(state));
      }
    } else {
      requireFixture(state.bookmark === input.bookmark);
      await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
      if (state.phase === 'prepared') {
        requireFixture(state.digest === (await fixtureDigest(env.DB, at)));
        state = { ...state, phase: 'observed' };
        await env.RECOVERY.put(key, JSON.stringify(state));
      }
      requireFixture(state.phase === 'observed' || state.phase === 'verified');
      await reconcileBookmark(env, input.bookmark);
      await verify(env, state);
      state = { ...state, phase: 'verified' };
      await env.RECOVERY.put(key, JSON.stringify(state));
    }
  }
  return Response.json({
    phase: state.phase,
    at: state.at,
    publicationRevisions: revisionColumns.length,
    survivingClients: state.revisions.clients.length,
  });
}
