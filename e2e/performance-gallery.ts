import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import library from './fixtures/performance/manifest.json' with { type: 'json' };

// Keep the rehearsal portfolio's service mix and display order. The synthetic
// library has extra images for the earlier capacity runs.
export const benchmarkPhotos = { family: 18, maternity: 11, newborn: 9 } as const;
export const benchmarkTotal = Object.values(benchmarkPhotos).reduce<number>(
  (n, count) => n + count,
  0,
);

export function benchmarkGallery<T extends { id: string; tag: string }>(images: readonly T[]) {
  const selected = Object.entries(benchmarkPhotos).flatMap(([tag, count]) =>
    images.filter((photo) => photo.tag === tag).slice(0, count),
  );
  if (new Set(selected.map((photo) => photo.id)).size !== benchmarkTotal)
    throw Error('Incomplete or duplicate performance photos for the rehearsal portfolio');
  return selected;
}

export const studioBenchmark = process.env.RI_STUDIO_BENCHMARK === '1';
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

async function syntheticGallery() {
  return Promise.all(
    benchmarkGallery(library.images).map(async (image) => {
      const { id, tag, altText, variants } = image;
      async function read(name: keyof typeof variants) {
        const v = variants[name];
        const bytes = await readFile('e2e/fixtures/performance/' + v.file);
        if (bytes.length !== v.bytes || digest(bytes) !== v.sha256)
          throw Error('Performance fixture integrity failed');
        return bytes;
      }
      return {
        id,
        tag,
        altText,
        width: variants.full.width,
        height: variants.full.height,
        variants: {
          full: await read('full'),
          card: await read('card'),
          thumb: await read('thumb'),
        },
      };
    }),
  );
}

// T050 already prepared metadata-free WebPs. Verify the private inventory and
// the same ordered object digest as the deployed fixture before seeding a test.
async function studioGallery() {
  const root = '.wrangler/t050-measure/';
  const { rows } = JSON.parse(await readFile(root + 'fixture.json', 'utf8')) as {
    rows: { id: string; group: string; alt: string; width: number; height: number }[];
  };
  if (
    digest(JSON.stringify(rows)) !==
    'b67dcdda6573b79f49eb00914d7f5fffbe77391d639bab5eab5450844c4050cd'
  )
    throw Error('Expected the original T050 gallery metadata and order');
  const objects: string[][] = [];
  const images = [];
  for (const { id, group, alt, width, height } of rows) {
    const read = (name: string) => readFile(root + 'webp/' + id + '/' + name + '.webp');
    const variants = {
      full: await read('full'),
      card: await read('card'),
      thumb: await read('thumb'),
    };
    objects.push(['originals/' + id + '/source', digest(variants.full)]);
    for (const [name, bytes] of Object.entries(variants))
      objects.push(['images/' + id + '/' + name + '.webp', digest(bytes)]);
    images.push({ id, tag: group, altText: alt, width, height, variants });
  }
  if (
    digest(JSON.stringify(objects)) !==
    '20ff61e554334c99a87d780d1ea9995416b98207711851fc8602f0b83b86237d'
  )
    throw Error('Expected the original T050 gallery bytes');
  return benchmarkGallery(images);
}

let loaded: ReturnType<typeof syntheticGallery> | undefined;
export function loadGallery() {
  return (loaded ??= studioBenchmark ? studioGallery() : syntheticGallery());
}
