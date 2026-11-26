import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, unlinkSync } from 'node:fs';
import sharp from 'sharp';
import { join, dirname, basename } from 'node:path';
import { privateText, containsPrivateData, archiveTexts } from './privacy-gates';
const artifacts = process.argv.includes('--artifacts');
const requireDiagnostic = artifacts && process.argv.includes('--require-diagnostic');
let retryTrace = false;
let retryScreenshot = false;
let checked = 0,
  failed = 0;
function unsafeReportMember(text: string) {
  // Report errors are test diagnostics. Their message key shares a name with
  // inquiry copy. Inspect its text and keep other message fields private.
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    return privateText(text);
  }
  if (!Array.isArray(report?.tests)) return privateText(text);
  for (const test of report.tests) {
    if (!Array.isArray(test?.results)) return true;
    for (const result of test.results) {
      if (!Array.isArray(result?.errors)) continue;
      for (const error of result.errors) {
        if (typeof error?.message !== 'string') continue;
        if (privateText(error.message)) return true;
        error.message = '[redacted]';
      }
    }
  }
  return privateText(JSON.stringify(report));
}
async function check(file: string) {
  if (!existsSync(file)) return;
  const bytes = readFileSync(file);
  const retry = /[\\/]([^\\/]+-)?retry1[\\/]/.test(file);
  if (/\.(png|jpg|jpeg|webp|pdf|woff2?)$/i.test(file)) {
    if (
      retry &&
      /\.png$/i.test(file) &&
      basename(file) === 'masked-failure.png' &&
      requireDiagnostic
    ) {
      try {
        const bounds = JSON.parse(
          readFileSync(join(dirname(file), 'diagnostic-mask-bounds.json'), 'utf8'),
        );
        const left = Math.floor(bounds.x + bounds.width / 2),
          top = Math.floor(bounds.y + bounds.height / 2);
        const rgb = await sharp(bytes)
          .extract({ left, top, width: 1, height: 1 })
          .removeAlpha()
          .raw()
          .toBuffer();
        if (!rgb.equals(Buffer.from([255, 0, 255]))) throw new Error();
        retryScreenshot = true;
      } catch {
        failed++;
        unlinkSync(file);
        console.error('Withheld an unverifiable failure screenshot.');
      }
    }
    return;
  }
  if (artifacts && /\.zip$/i.test(file)) {
    try {
      const contents = archiveTexts(bytes);
      // The private recorder writes just the runner timeline. Raw browser streams,
      // resource blobs and embedded screenshots are outside its capture format.
      if (
        contents.length !== 2 ||
        contents[0] !== 'test.trace' ||
        bytes.lastIndexOf(Buffer.from([80, 75, 5, 6])) !== bytes.length - 22
      )
        throw new Error();
      if (contents.some((value) => privateText(value))) throw new Error();
      const timeline = contents.some((member) =>
        member.split('\n').some((line) => {
          try {
            const event = JSON.parse(line);
            return event.type === 'after' && event.error;
          } catch {
            return false;
          }
        }),
      );
      if (requireDiagnostic && !timeline) throw new Error();
      if (retry && /[\\/]trace\.zip$/.test(file)) retryTrace = true;
      checked++;
    } catch {
      failed++;
      unlinkSync(file);
      console.error('Withheld an unsafe or unreadable diagnostic archive.');
    }
    return;
  }
  const text = bytes.toString('utf-8');
  checked++;
  // Encoded fonts/images can accidentally contain URL-like byte sequences. The report ZIP
  // is decoded below so every embedded member is inspected.
  let unsafe = containsPrivateData(
    text.replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]+/g, '[binary asset]'),
    artifacts,
  );
  for (const match of text.matchAll(
    /(?:data:application\/zip;base64,|playwrightReportBase64\s*=\s*["'])([A-Za-z0-9+/=]+)/g,
  )) {
    try {
      unsafe ||= archiveTexts(Buffer.from(match[1]!, 'base64')).some((value) =>
        artifacts ? unsafeReportMember(value) : containsPrivateData(value, false),
      );
    } catch {
      unsafe = true;
    }
  }
  if (unsafe) {
    if (artifacts) unlinkSync(file);
    failed++;
    console.error(
      artifacts
        ? 'Private data detected in diagnostic artifacts.'
        : `Secret pattern detected in ${file}.`,
    );
  }
}
async function walk(path: string) {
  if (!existsSync(path)) return;
  for (const item of readdirSync(path, { withFileTypes: true })) {
    const file = join(path, item.name);
    if (item.isDirectory()) await walk(file);
    else await check(file);
  }
}
if (artifacts) {
  await walk('test-results');
  await walk('playwright-report');
  if (
    requireDiagnostic &&
    (process.env.RI_DIAGNOSTIC_TRACE === 'off' || !retryTrace || !retryScreenshot)
  ) {
    failed++;
    console.error('Required retry trace or masked screenshot is missing or unreadable.');
  }
} else {
  const files = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { encoding: 'utf-8' },
  )
    .split('\0')
    .filter(Boolean);
  for (const file of files) await check(file);
}
console.log(`Privacy gate checked ${checked} files; ${failed} blocked.`);
process.exitCode = failed ? 1 : 0;
