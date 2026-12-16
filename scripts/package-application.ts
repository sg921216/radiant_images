import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';
import { extractPredecessor, stageWeb } from './stage-application';
import { stagePredecessor, stageRollbackApi } from './stage-predecessor';
import { releaseManifests } from './release-artifacts';
import { checkSettings } from './release-gate';

const root = resolve('.');
const require = createRequire(import.meta.url);
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');

async function removeStage(directory: string, parent: string) {
  const owned = await realpath(directory);
  if (dirname(owned) !== (await realpath(parent)) || !basename(owned).startsWith('package-ri-'))
    throw Error('Unexpected staging directory');
  await rm(owned, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// Produce an offline candidate. Qualification and release use this ZIP, never a rebuild.
export async function packageApplication(
  output: string,
  values: Record<string, string | undefined>,
  build: 'v1' | 'bounded-001' = 'v1',
) {
  checkSettings(values);
  const bounded = build === 'bounded-001';
  const parent = join(root, '.wrangler');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, 'package-ri-'));
  const archive = join(directory, 'archive');
  // Trial-only UI flags and local Vite overrides must not leak into a release.
  const inherited = { ...process.env };
  for (const name of Object.keys(inherited)) if (/^VITE_/i.test(name)) delete inherited[name];
  const environment = {
    ...inherited,
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    VITE_WEB_ORIGIN: values.WEB_ORIGIN,
    VITE_API_ORIGIN: values.API_ORIGIN,
    VITE_TURNSTILE_SITE_KEY: values.TURNSTILE_SITE_KEY,
    VITE_PUBLIC_CONTACT_EMAIL: values.PUBLIC_CONTACT_EMAIL,
  };
  function run(cwd: string, args: string[]) {
    execFileSync(process.execPath, args, {
      cwd,
      env: environment,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  }
  try {
    const source = bounded ? await extractPredecessor(root, directory) : root;
    if (bounded) {
      await stagePredecessor(root, source);
      stageRollbackApi(root, source);
    }
    const web = await stageWeb(root, join(directory, 'build'), source);
    const webRequire = createRequire(join(web, 'package.json'));
    run(web, [
      join(dirname(webRequire.resolve('@react-router/dev/package.json')), 'bin.js'),
      'build',
    ]);
    for (const script of ['sitemap', 'security'])
      run(web, [
        '--import',
        pathToFileURL(require.resolve('tsx')).href,
        'scripts/' + script + '.ts',
      ]);
    await cp(join(web, 'build/client'), join(archive, 'assets'), { recursive: true });
    // Only bundle modules go into the upload. Never copy state, source maps,
    // local bindings, or the rehearsal worker into the production archive.
    for (const [service, entry] of [
      ['api', 'index.js'],
      ['web', 'worker.js'],
    ] as const) {
      const cwd = join(source, 'apps', service);
      const out = join(directory, 'bundle-' + service);
      run(cwd, [
        wrangler,
        'deploy',
        '--dry-run',
        '--minify',
        '--config',
        'wrangler.toml',
        ...(service === 'web' ? ['--assets', join(archive, 'assets')] : []),
        '--outdir',
        out,
      ]);
      await mkdir(join(archive, service));
      await cp(join(out, entry), join(archive, service, entry));
    }
    const manifests = releaseManifests(archive);
    const files: Record<string, Uint8Array> = {};
    for (const [section, manifest] of Object.entries(manifests))
      for (const file of manifest.files) {
        const name = section + '/' + file.path;
        files[name] = await readFile(join(archive, name));
        if (
          bounded &&
          section === 'assets' &&
          /\.(m?js|html)$/.test(name) &&
          new TextDecoder().decode(files[name]).includes('/public/bootstrap')
        )
          throw Error('Archived feed reference in bounded 001 browser assets');
      }
    const bytes = zipSync(files, { mtime: new Date(2000, 0, 1), level: 6 });
    const digest = createHash('sha256').update(bytes).digest('hex');
    await writeFile(output, bytes, { flag: 'wx', mode: 0o600 });
    return {
      package: digest,
      // The single API bundle includes issuance, recipient selection and Gmail transport.
      ...(!bounded && { delivery: manifests.api.sha256 }),
      api: manifests.api.sha256,
      web: manifests.web.sha256,
      assets: manifests.assets.sha256,
    };
  } finally {
    await removeStage(directory, parent);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = process.argv[2];
  if (!output || !output.endsWith('.zip')) throw Error('Supply a fresh output ZIP path');
  console.log(JSON.stringify(await packageApplication(output, process.env)));
}
