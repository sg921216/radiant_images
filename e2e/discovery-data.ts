import { SERVICE_CATEGORY_IDS } from '../packages/shared/src/constants';
import fixture from './fixtures/recovered-publication.json' with { type: 'json' };
import type { Env } from '../apps/api/src/env';

export const discoveryTypes = {
  school: '01K00000000000000000000101',
  events: '01K00000000000000000000102',
  empty: '01K00000000000000000000103',
  withdrawn: '01K00000000000000000000104',
};
export const discoveryDescription =
  'A synthetic studio description for the current portfolio publication.';
export const discoveryQuote = 'Our studio fixture was carefully photographed.';
export const discoveryArea = 'Connecticut River Valley <studio area>';
const types = [
  ['General', null],
  ['Maternity', SERVICE_CATEGORY_IDS.maternity],
  ['Newborn', SERVICE_CATEGORY_IDS.newborn],
  ['Family', SERVICE_CATEGORY_IDS.family],
  ['School', discoveryTypes.school],
  ['Events', discoveryTypes.events],
] as const;
export const photoId = (index: number) => '01K00000000000000000000' + String(110 + index);
export async function changeDiscovery(env: Env, input: { action: string; surface?: string }) {
  if (input.action === 'seed') {
    const statements = Object.entries(discoveryTypes).map(([key, id], i) =>
      env.DB.prepare(
        'INSERT INTO categories(id,name,normalized_name,sort_order,show_in_portfolio,offer_for_inquiries) VALUES (?,?,?,?,?,?)',
      ).bind(
        id,
        key[0]!.toUpperCase() + key.slice(1),
        key,
        3 + i,
        Number(key !== 'withdrawn'),
        Number(!['withdrawn', 'events'].includes(key)),
      ),
    );
    for (const [i, [name, category]] of types.entries()) {
      for (const [j, photo] of [fixture.photos.withdrawn, fixture.photos.approved].entries()) {
        const n = 2 * i + j,
          id = photoId(n);
        statements.push(
          env.DB.prepare(
            "INSERT INTO gallery_images(id,category_id,alt_text,sort_order,width,height,original_width,original_height,original_mime,original_bytes) VALUES (?,?,?,?,3,3,3,3,'image/webp',40)",
          ).bind(id, category, name + (j ? ' control fixture' : ' featured fixture'), n),
        );
        for (const [variant, encoded] of Object.entries(photo.webp)) {
          const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
          await env.MEDIA.put('images/' + id + '/' + variant + '.webp', data, {
            httpMetadata: { contentType: 'image/webp' },
          });
        }
      }
    }
    statements.push(
      env.DB.prepare(
        'INSERT INTO testimonials(id,quote,attribution,sort_order,permission_confirmed_at) VALUES (?,?,?,0,?)',
      ).bind(
        '01K00000000000000000000140',
        discoveryQuote,
        'Studio fixture',
        '2026-11-26T00:00:00.000Z',
      ),
      env.DB.prepare(
        'UPDATE site_content SET home_intro_md=?,service_area=?,description_overrides=?,social_links=? WHERE id=1',
      ).bind(
        'Published studio introduction.',
        discoveryArea,
        JSON.stringify({ portfolio: discoveryDescription }),
        JSON.stringify([
          {
            id: '01K00000000000000000000141',
            label: 'Studio profile',
            url: 'https://social.example.invalid/studio',
          },
        ]),
      ),
    );
    await env.DB.batch(statements);
  } else if (input.action === 'withdraw') {
    const index = types.findIndex(([name]) => name.toLowerCase() === input.surface);
    if (index < 0) return new Response(null, { status: 400 });
    await env.DB.prepare('DELETE FROM gallery_images WHERE id=?')
      .bind(photoId(index * 2))
      .run();
  } else if (input.action === 'hero' || input.action === 'clear-hero') {
    await env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1')
      .bind(input.action === 'hero' ? photoId(0) : null)
      .run();
  } else if (input.action === 'replace-hero' || input.action === 'invalid-hero') {
    const replacement = input.action === 'replace-hero' ? photoId(1) : photoId(99);
    try {
      await env.DB.batch([
        env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1').bind(replacement),
        env.DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(photoId(0)),
      ]);
    } catch (error) {
      if (input.action === 'invalid-hero' && String(error).includes('FOREIGN KEY')) {
        return new Response(null, { status: 409 });
      }
      throw error;
    }
  } else if (input.action === 'edit') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM testimonials'),
      env.DB.prepare(
        'UPDATE site_content SET home_intro_md=?,service_area=?,social_links=?,description_overrides=? WHERE id=1',
      ).bind(
        'A newly published introduction.',
        'Revised service area',
        '[]',
        JSON.stringify({
          portfolio: 'Explore the newly published studio collection and current portraits.',
        }),
      ),
    ]);
  } else if (input.action === 'withhold' || input.action === 'resume') {
    await env.DB.prepare('UPDATE lifecycle_state SET restore_status=? WHERE id=1')
      .bind(input.action === 'withhold' ? 1 : 0)
      .run();
  } else return new Response(null, { status: 400 });
  return Response.json({ committedAt: Date.now() });
}
