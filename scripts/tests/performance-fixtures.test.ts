import { expect, test } from 'vitest';
import sharp from 'sharp';
import { performanceImage } from '../performance-fixtures';
import { benchmarkGallery } from '../../e2e/performance-gallery';
import manifest from '../../e2e/fixtures/performance/manifest.json';

test('the 38-photo benchmark matches the rehearsal order and rejects incomplete service groups', () => {
  const photos = benchmarkGallery(manifest.images);
  expect(photos.map((photo) => photo.tag)).toEqual([
    ...Array(18).fill('family'),
    ...Array(11).fill('maternity'),
    ...Array(9).fill('newborn'),
  ]);
  expect(benchmarkGallery(photos)).toEqual(photos);
  expect(() => benchmarkGallery(photos.slice(1))).toThrow(/incomplete/i);
  expect(() => benchmarkGallery([photos[1]!, ...photos.slice(1)])).toThrow(/duplicate/i);
});

test('synthetic load assets are distinct, metadata-free, dimensioned and within the profile transfer envelope', async () => {
  const a = await performanceImage(1, 320, true, 12 * 1024, 16 * 1024),
    b = await performanceImage(2, 320, true, 12 * 1024, 16 * 1024);
  expect(a.length).toBeGreaterThanOrEqual(12 * 1024);
  expect(a.length).toBeLessThanOrEqual(16 * 1024);
  const info = await sharp(a).metadata();
  expect(info.height).toBe(320);
  expect(info.width).toBe(213);
  expect(info.exif).toBeUndefined();
  expect(a.equals(b)).toBe(false);
});
