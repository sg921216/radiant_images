import { ulid } from 'ulid';
import { SHOOT_TYPES, type PricingDraft } from '@radiant/shared';
import { publishSection } from './publication';
export { currentPricing } from './publicContent';
export async function publishPricing(
  db: D1Database,
  draft: PricingDraft,
  actor: string,
  requestId: string,
  now: Date,
  expected: string,
) {
  const revisionId = ulid();
  const publishedAt = now.toISOString();
  const packages = SHOOT_TYPES.flatMap((type) =>
    draft.packages
      .filter((p) => p.shootType === type)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p, index) => ({ ...p, id: ulid(), sortOrder: index })),
  );
  const etag = await publishSection(
    db,
    'pricing',
    expected,
    {
      actor,
      action: 'pricing.published',
      entityType: 'pricing_revision',
      entityId: revisionId,
      outcome: 'ok',
      requestId,
      detail: { count: packages.length },
    },
    (guard) => [
      db
        .prepare(
          `INSERT INTO pricing_revisions (id,published_at,created_by) SELECT ?,?,? WHERE ${guard}`,
        )
        .bind(revisionId, publishedAt, actor),
      ...packages.map((p) =>
        db
          .prepare(
            `INSERT INTO pricing_packages (id,revision_id,shoot_type,sort_order,name,price_cents,description,inclusions) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,
          )
          .bind(
            p.id,
            revisionId,
            p.shootType,
            p.sortOrder,
            p.name,
            p.priceCents,
            p.description,
            JSON.stringify(p.inclusions),
          ),
      ),
      db
        .prepare(
          `INSERT INTO pricing_publication (id,current_revision_id) SELECT 1,? WHERE ${guard} ON CONFLICT(id) DO UPDATE SET current_revision_id=excluded.current_revision_id`,
        )
        .bind(revisionId),
    ],
  );
  return { etag, value: { revisionId, publishedAt, packages } };
}
