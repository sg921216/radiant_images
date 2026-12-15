import { env } from 'cloudflare:workers';
import { recoveryTime, type recoverySnapshot } from './recovery-copy';
import publication from '../../../../e2e/fixtures/recovered-publication.json';
export const variants = ['full', 'card', 'thumb'] as const;
type Snapshot = Awaited<ReturnType<typeof recoverySnapshot>>;
type Photo = typeof publication.photos.approved;
export const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export function insertFixtureRow(
  table:
    | 'clients'
    | 'client_session_details'
    | 'gallery_images'
    | 'questionnaire_invites'
    | 'client_emails'
    | 'questionnaire_responses',
  row: Record<string, string | number | null>,
) {
  const columns = Object.keys(row);
  return env.DB.prepare(
    `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
  ).bind(...Object.values(row));
}

export function capturedPhoto(photo: Photo, category: { tag: string } | { category_id: string }) {
  return {
    id: photo.id,
    ...category,
    alt_text: photo.altText,
    sort_order: photo.sortOrder,
    width: 3,
    height: 3,
    original_width: 3,
    original_height: 3,
    original_mime: 'image/webp',
    original_bytes: bytes(photo.webp.full).length,
    created_at: recoveryTime.toISOString(),
    updated_at: recoveryTime.toISOString(),
  };
}

export async function seedPublication(copy: Snapshot) {
  const legacy = (
    await env.DB.prepare('PRAGMA table_info(gallery_images)').all<{ name: string }>()
  ).results.some(({ name }) => name === 'tag');
  const service = publication.service;
  const liveCategory = legacy
    ? { tag: service }
    : {
        category_id: (await env.DB.prepare('SELECT id FROM categories WHERE service_key=?')
          .bind(service)
          .first<string>('id'))!,
      };
  const savedCategory =
    copy.version === 1
      ? { tag: service }
      : {
          category_id: String(copy.tables.categories!.find((c) => c.service_key === service)!.id),
        };
  for (const photo of Object.values(publication.photos)) {
    copy.tables.gallery_images!.push(capturedPhoto(photo, savedCategory));
    await insertFixtureRow('gallery_images', capturedPhoto(photo, liveCategory)).run();
    await env.MEDIA.put(`originals/${photo.id}/source`, bytes(photo.webp.full), {
      httpMetadata: { contentType: 'image/webp' },
    });
    for (const variant of variants)
      await env.MEDIA.put(`images/${photo.id}/${variant}.webp`, bytes(photo.webp[variant]), {
        httpMetadata: { contentType: 'image/webp' },
      });
  }
  if (copy.version === 2) {
    if (!legacy) {
      await env.DB.batch([
        insertFixtureRow('clients', {
          ...copy.tables.clients![0]!,
          session_type_id: liveCategory.category_id!,
        }),
        insertFixtureRow('client_session_details', copy.tables.client_session_details![0]!),
      ]);
    }
    copy.tables.site_content![0]!.hero_image_id = publication.photos.withdrawn.id;
    for (const { id, quote, attribution, sortOrder } of Object.values(publication.testimonials)) {
      const at = recoveryTime.toISOString();
      copy.tables.testimonials!.push({
        id,
        quote,
        attribution,
        sort_order: sortOrder,
        permission_confirmed_at: at,
      });
      if (!legacy)
        await env.DB.prepare(
          'INSERT INTO testimonials (id,quote,attribution,sort_order,permission_confirmed_at) VALUES (?,?,?,?,?)',
        )
          .bind(id, quote, attribution, sortOrder, at)
          .run();
    }
    if (!legacy)
      await env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1')
        .bind(publication.photos.withdrawn.id)
        .run();
  }
  return legacy;
}
