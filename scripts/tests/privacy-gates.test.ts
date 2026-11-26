import { expect, test } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { privateText, archiveTexts } from '../privacy-gates';
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
test('artifact and secret checks recognize raw, escaped and URL-encoded access tokens without emitting them', () => {
  const token = 'a'.repeat(43);
  for (const text of [
    `/q/${token}`,
    `/questionnaire/${token}`,
    `/admin/callback#code=${token}`,
    `Bearer ${token}`,
    encodeURIComponent(`/q/${token}`),
    `/q\\/${token}`,
    ['-----BEGIN ', 'PRIVATE KEY-----'].join(''),
    ['GMAIL_REFRESH_', 'TOKEN="1//actualcredentialvalue"'].join(''),
  ])
    expect(privateText(text)).toBe(true);
  expect(
    privateText('GMAIL_REFRESH_TOKEN="synthetic-refresh"\n/q/[redacted]\nBearer [redacted]'),
  ).toBe(false);
});
test('artifact checks inspect compressed HTML-report ZIP entries and reject unsupported binary traces', () => {
  const content = Buffer.from('/q/' + 'b'.repeat(43)),
    compressed = deflateRawSync(content),
    name = Buffer.from('result.json');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(compressed.length, 18);
  header.writeUInt32LE(content.length, 22);
  header.writeUInt16LE(name.length, 26);
  const zip = Buffer.concat([header, name, compressed]);
  expect(archiveTexts(zip).some(privateText)).toBe(true);
  header.writeUInt16LE(99, 8);
  expect(() => archiveTexts(Buffer.concat([header, name, compressed]))).toThrow();
});

test.each([
  ['session URL', '/s/' + 'ab'.repeat(32)],
  ['proof', JSON.stringify({ code: ['Q8XR', 'B7PJ'].join('-') })],
  ['grant', JSON.stringify({ rememberedAccess: 'x'.repeat(43) })],
  ['contact', JSON.stringify({ email: ['trace.fixture', 'example.invalid'].join('@') })],
  ['inquiry', JSON.stringify({ message: ['Private fixture', 'inquiry text'].join(' ') })],
])('withholds %s from a retained diagnostic', (_description, entry) => {
  expect(privateText(entry)).toBe(true);
});

test.each(['display', 'lowercase display', 'compact', 'lowercase compact'])(
  'withholds a verification proof in a text attachment, spelling %s',
  (spelling) => {
    const groups = ['Q8XR', 'B7PJ'];
    const formatted = groups.join(spelling.includes('display') ? '-' : '');
    const proof = spelling.includes('lowercase') ? formatted.toLowerCase() : formatted;
    const parent = realpathSync(tmpdir());
    const directory = realpathSync(mkdtempSync(join(parent, 'ri-proof-gate-')));
    if (dirname(directory) !== parent || !basename(directory).startsWith('ri-proof-gate-'))
      throw new Error('Unexpected proof test directory');
    try {
      const resultDir = join(directory, 'test-results');
      mkdirSync(resultDir);
      const attachment = join(resultDir, 'verification-status.txt');
      writeFileSync(attachment, 'Verification code: ' + proof);
      const valueOnly = join(resultDir, 'field-value.txt');
      writeFileSync(valueOnly, proof + '\n');
      const jsonValue = join(resultDir, 'field-value.json');
      writeFileSync(jsonValue, JSON.stringify(proof));
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
          resolve('scripts/check-privacy.ts'),
          '--artifacts',
        ],
        { cwd: directory, encoding: 'utf8' },
      );
      if (result.error) throw result.error;
      expect.soft(result.status).toBe(1);
      expect.soft(existsSync(attachment)).toBe(false);
      expect.soft(existsSync(valueOnly)).toBe(false);
      expect.soft(existsSync(jsonValue)).toBe(false);
      expect((result.stdout + result.stderr).includes(proof)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test('inspects an extensionless attached resource for private text', () => {
  const bytes = Buffer.from('/q/' + 'c'.repeat(43));
  const name = Buffer.from('resources/' + '0'.repeat(40));
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt32LE(bytes.length, 18);
  header.writeUInt32LE(bytes.length, 22);
  header.writeUInt16LE(name.length, 26);
  expect(archiveTexts(Buffer.concat([header, name, bytes])).some(privateText)).toBe(true);
});

test.each(['disabled', 'missing', 'unreadable', 'unsafe attachment'])(
  'the diagnostic gate fails closed for %s evidence',
  (condition) => {
    const parent = realpathSync(tmpdir());
    const directory = realpathSync(mkdtempSync(join(parent, 'ri-diagnostic-test-')));
    if (dirname(directory) !== parent || !basename(directory).startsWith('ri-diagnostic-test-'))
      throw new Error('Unexpected diagnostic test directory');
    try {
      const resultDir = join(directory, 'test-results', 'trial-retry1');
      mkdirSync(resultDir, { recursive: true });
      const archive = join(resultDir, 'trace.zip');
      const attachment = join(resultDir, 'diagnostic.txt');
      if (condition === 'unreadable') writeFileSync(archive, 'This is not a ZIP archive.');
      if (condition === 'unsafe attachment') writeFileSync(attachment, '/q/' + 'x'.repeat(43));
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
          resolve('scripts/check-privacy.ts'),
          '--artifacts',
          '--require-diagnostic',
        ],
        {
          cwd: directory,
          encoding: 'utf8',
          env: { ...process.env, RI_DIAGNOSTIC_TRACE: condition === 'disabled' ? 'off' : 'on' },
        },
      );
      if (result.error) throw result.error;
      expect.soft(result.status).toBe(1);
      expect.soft((result.stdout + result.stderr).includes('x'.repeat(43))).toBe(false);
      if (condition === 'unreadable') expect(existsSync(archive)).toBe(false);
      if (condition === 'unsafe attachment') expect(existsSync(attachment)).toBe(false);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  },
);
