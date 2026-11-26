import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { securityHeaders } from '../security-headers';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { marketingPaths } from '../../e2e/marketing-routes';
import { routeMetadata } from '../../apps/web/app/lib/metadata';
test('a build containing eight copies of the same page description cannot publish its security policy', async () => {
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(join(parent, 'ri-meta-'));
  try {
    await mkdir(join(directory, 'public'));
    await writeFile(
      join(directory, 'public/_headers'),
      '/*\n  Content-Security-Policy: __BUILD_CSP__\n',
    );
    for (const path of marketingPaths) {
      const target = join(directory, 'build/client', path, 'index.html');
      await mkdir(dirname(target), { recursive: true });
      await writeFile(
        target,
        '<title>' +
          routeMetadata(path).title +
          '</title><meta name="description" content="' +
          routeMetadata('/').description +
          '"/>',
      );
    }
    await writeFile(join(directory, 'build/client/__spa-fallback.html'), '<title>Private</title>');
    const run = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), resolve('apps/web/scripts/security.ts')],
      { cwd: directory, encoding: 'utf8' },
    );
    expect(run.stderr).toMatch(/marketing.*(metadata|description)/i);
    expect(run.status).toBe(1);
  } finally {
    expect(dirname(await realpath(directory))).toBe(parent);
    await rm(directory, { recursive: true, force: true });
  }
});
test('the static policy leaves room for both published JSON hashes within the complete 2000 character line', () => {
  const scripts = Array.from(
    { length: 33 },
    (_, i) => '<script>window.fixture=' + i + '</script>',
  ).join('');
  expect(() => securityHeaders([scripts], 'https://api.example.invalid')).toThrow(/policy|budget/i);
});
test('CSP hashes every prerendered inline script and permits only the configured API and CAPTCHA origins', () => {
  const script = 'window.synthetic=true;';
  const headers = securityHeaders(
    [`<script>${script}</script><script src="/assets/app.js"></script>`],
    'https://api.example.invalid',
  );
  expect(headers['Content-Security-Policy']).toContain(
    `'sha256-${createHash('sha256').update(script).digest('base64')}'`,
  );
  expect(headers['Content-Security-Policy']).toContain(
    "connect-src 'self' https://api.example.invalid https://challenges.cloudflare.com",
  );
  expect(headers['Content-Security-Policy']).not.toContain("script-src 'unsafe-inline'");
  expect(headers['Content-Security-Policy']).toContain("'wasm-unsafe-eval'");
  expect(headers['Content-Security-Policy']).not.toContain("'unsafe-eval'");
  expect(headers['Content-Security-Policy']).toContain('https://challenges.cloudflare.com data:;');
  expect(headers['Referrer-Policy']).toBe('no-referrer');
  expect(() => securityHeaders([], 'https://api.invalid\r\nInjected: yes')).toThrow();
});
