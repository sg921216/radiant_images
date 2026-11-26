import { readFile, unlink, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

// Wrangler's --outfile is a multipart upload envelope. Keep the executable module only.
export async function archiveFixtureModule(upload: string, archive: string) {
  try {
    const bytes = await readFile(upload);
    const firstLine = bytes.subarray(0, bytes.indexOf('\r\n')).toString();
    if (!firstLine.startsWith('--')) throw new Error('Invalid local Worker bundle');
    const form = await new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': 'multipart/form-data; boundary=' + firstLine.slice(2) },
    }).formData();
    const metadata = form.get('metadata');
    if (typeof metadata !== 'string') throw new Error('Missing Worker metadata');
    const name: string = JSON.parse(metadata).main_module;
    const main = form.get(name);
    if (
      !main ||
      typeof main === 'string' ||
      [...form.keys()].some((k) => k !== 'metadata' && k !== name && k !== name + '.map')
    )
      throw new Error('Expected a self-contained local Worker module');
    await writeFile(archive, new Uint8Array(await main.arrayBuffer()));
  } finally {
    await unlink(upload);
  }
}

// Read only nonsecret evidence while the isolated servers are stopped.
export async function inspectFixtureShares(
  db: D1Database,
  clients: readonly [string, string],
  now: Date,
) {
  if (clients[0] === clients[1]) throw new Error('Expected two distinct fixture clients');
  const rows = (
    await db
      .prepare(
        `SELECT l.generation_id AS generation,
      (SELECT MIN(expires_at) FROM client_session_codes WHERE link_id=l.id AND used_at IS NULL) AS codeDeadline,
      (SELECT MIN(expires_at) FROM client_session_grants WHERE link_id=l.id) AS grantDeadline
      FROM client_session_links l WHERE client_id IN (?,?) AND retired_at IS NULL`,
      )
      .bind(...clients)
      .all<{ generation: string; codeDeadline: string | null; grantDeadline: string | null }>()
  ).results;
  const generation = rows[0]?.generation;
  if (rows.length !== 2 || !generation || rows.some((r) => r.generation !== generation))
    throw new Error('Expected two active shares under the outgoing generation');
  const deadlines = rows
    .flatMap((r) => [r.codeDeadline, r.grantDeadline])
    .map((value) => Date.parse(value ?? ''));
  if (!deadlines.every((deadline) => deadline > now.getTime()))
    throw new Error('Expected two unexpired codes and two unexpired grants');
  return { generation, earliestDeadline: Math.min(...deadlines) };
}

type SessionResponse = { status: number; body: unknown };
export type RecoveredSessionResponses = {
  rememberedView: SessionResponse;
  verification: SessionResponse;
};

export async function checkFixtureRetirement(
  db: D1Database,
  generation: string,
  expectedMarkers: number,
  recovered?: RecoveredSessionResponses,
) {
  const result = await db
    .prepare(
      `SELECT
    (SELECT count(*) FROM client_session_links WHERE generation_id=?1 AND retired_at IS NOT NULL) AS markers,
    (SELECT count(*) FROM client_session_links WHERE generation_id=?1 AND (retired_at IS NULL OR token_hash IS NOT NULL OR recipient_hash IS NOT NULL)) AS active,
    (SELECT count(*) FROM client_session_codes c JOIN client_session_links l ON l.id=c.link_id WHERE l.generation_id=?1) AS codes,
    (SELECT count(*) FROM client_session_grants g JOIN client_session_links l ON l.id=g.link_id WHERE l.generation_id=?1) AS grants`,
    )
    .bind(generation)
    .first<{ markers: number; active: number; codes: number; grants: number }>();
  if (
    !result ||
    result.markers !== expectedMarkers ||
    result.active ||
    result.codes ||
    result.grants
  )
    throw new Error('Fixture retirement is incomplete');

  if (recovered) {
    const unavailable = {
      status: 404,
      body: { error: { code: 'not_available', message: 'This page is not available.' } },
    };
    if (!isDeepStrictEqual(recovered.rememberedView, unavailable))
      throw new Error('Recovered view did not return neutral unavailability');
    if (!isDeepStrictEqual(recovered.verification, unavailable))
      throw new Error('Recovered verification did not return neutral unavailability');
  }
}
