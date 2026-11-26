import { testimonialListSchema, type TestimonialInput } from '@radiant/shared';
import { ApiFault } from '../middleware/validate';
import type { AuditEvent } from './audit';
import { mutationAudit } from './mutation';
import { PublicationRefusal, readPublication } from './publication';

export async function ownerTestimonials(db: D1Database) {
  const { rows, etag } = await readPublication(
    db,
    'testimonials',
    db.prepare(
      'SELECT id,quote,attribution,sort_order AS sortOrder FROM testimonials ORDER BY sort_order',
    ),
  );
  return { rows: testimonialListSchema.parse(rows), etag };
}
// Compare exact words and attribution in the same transaction that grants publication permission.
const missingConsent = `SELECT j.key AS position FROM json_each(?) j
 LEFT JOIN testimonials t ON t.id=j.value->>'$.id'
 WHERE (t.id IS NULL OR t.quote<>j.value->>'$.quote' OR t.attribution<>j.value->>'$.attribution')
 AND coalesce(j.value->>'$.permissionConfirmed',0)<>1`;
export async function saveTestimonials(
  db: D1Database,
  rows: TestimonialInput[],
  expected: string,
  event: AuditEvent,
  now: string,
) {
  const input = JSON.stringify(rows),
    next = crypto.randomUUID().replaceAll('-', '');
  const accepted = 'EXISTS (SELECT 1 FROM site_content WHERE id=1 AND testimonials_revision=?)';
  const [prior, missing, changed] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT testimonials_revision FROM site_content WHERE id=1'),
    db.prepare(missingConsent).bind(input),
    db
      .prepare(
        `UPDATE site_content SET testimonials_revision=?,updated_at=? WHERE id=1 AND testimonials_revision=? AND NOT EXISTS (${missingConsent})`,
      )
      .bind(next, now, expected, input),
    mutationAudit(db, event, { skipUnchanged: true }),
    db
      .prepare(
        `DELETE FROM testimonials WHERE id NOT IN (SELECT value->>'$.id' FROM json_each(?)) AND ${accepted}`,
      )
      .bind(input, next),
    // Stage sort positions above the safe input range so that two entries can exchange places.
    db
      .prepare(`UPDATE testimonials SET sort_order=9007199254740992+rowid WHERE ${accepted}`)
      .bind(next),
    db
      .prepare(
        `INSERT INTO testimonials(id,quote,attribution,sort_order,permission_confirmed_at)
   SELECT value->>'$.id',value->>'$.quote',value->>'$.attribution',value->>'$.sortOrder',? FROM json_each(?) WHERE ${accepted}
   ON CONFLICT(id) DO UPDATE SET sort_order=excluded.sort_order,quote=excluded.quote,attribution=excluded.attribution,
   permission_confirmed_at=CASE WHEN testimonials.quote=excluded.quote AND testimonials.attribution=excluded.attribution
   THEN testimonials.permission_confirmed_at ELSE excluded.permission_confirmed_at END`,
      )
      .bind(now, input, next),
  ]);
  if (prior?.results[0]?.testimonials_revision !== expected)
    throw new PublicationRefusal('testimonials', 412);
  if (missing?.results.length)
    throw new ApiFault(
      400,
      'validation_failed',
      'Confirm permission for the edited testimonials.',
      Object.fromEntries(
        missing.results.map((r) => [
          r.position + '.permissionConfirmed',
          'Confirm that the client approved this quotation and attribution.',
        ]),
      ),
    );
  if (changed?.meta.changes !== 1) throw Error('Testimonial publication did not advance.');
  return {
    etag: '"' + next + '"',
    rows: rows
      .map(({ permissionConfirmed: _permission, ...row }) => row)
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}
