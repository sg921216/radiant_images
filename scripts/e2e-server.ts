import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { unzipSync } from 'fflate';
import { setTimeout as delay } from 'node:timers/promises';
import { localImageServer } from './local-image-server';
import { migrateSynthetic } from './test-setup';
import { stagePredecessor } from './stage-predecessor';
import type { Env } from '../apps/api/src/env';
import type { RecoveredSessionResponses } from './session-rotation-fixture';

const require = createRequire(import.meta.url);
async function listen(server: Server) {
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Loopback port unavailable.');
  return 'http://127.0.0.1:' + address.port;
}
function close(server: Server) {
  return server.listening
    ? new Promise<void>((ok, fail) => server.close((error) => (error ? fail(error) : ok())))
    : Promise.resolve();
}
async function stopProcess(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise<void>((ok) => child.once('exit', () => ok()));
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  else process.kill(-child.pid, 'SIGTERM');
  await done;
}
async function stageWeb(root: string, directory: string, sources = root) {
  const project = join(directory, 'apps/web'),
    source = join(sources, 'apps/web');
  const files = [
    'app',
    'public',
    'package.json',
    'react-router.config.ts',
    'tsconfig.json',
    'vite.config.ts',
    'assets/logo-320.webp',
    'assets/logo-640.webp',
    'scripts/security.ts',
    'scripts/sitemap.ts',
  ];
  for (const file of files) await cp(join(source, file), join(project, file), { recursive: true });
  for (const file of ['package.json', 'tsconfig.base.json', 'scripts/security-headers.ts'])
    await cp(join(sources, file), join(directory, file));
  // Individual dependency links keep Vite's writable node_modules caches worker-local.
  const pkg = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const dest = join(project, 'node_modules', name);
    await mkdir(dirname(dest), { recursive: true });
    const dependency =
      name === '@radiant/shared'
        ? join(sources, 'packages/shared')
        : join(root, 'apps/web/node_modules', name);
    await symlink(await realpath(dependency), dest, 'junction');
  }
  // Root build tools (Vite, tsx and TypeScript) use pnpm's pinned versions.
  for (const name of ['vite', 'typescript']) {
    const dest = join(directory, 'node_modules', name);
    await mkdir(dirname(dest), { recursive: true });
    await symlink(await realpath(join(root, 'node_modules', name)), dest, 'junction');
  }
  return project;
}
export async function launchStack() {
  const root = resolve('.');
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(join(parent, 'ri-worker-test-'));
  const decoder = localImageServer(),
    apiPort = createServer(),
    webPort = createServer();
  const children: ChildProcess[] = [];
  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    await Promise.all(children.map(stopProcess));
    await Promise.all([decoder, apiPort, webPort].map(close));
    const owned = await realpath(directory);
    if (dirname(owned) !== parent || !basename(owned).startsWith('ri-worker-test-'))
      throw new Error('Unexpected test directory.');
    await rm(owned, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
  try {
    const decoderOrigin = await listen(decoder);
    const api = await listen(apiPort);
    const web = await listen(webPort);
    const environment = {
      ...process.env,
      CI: 'true',
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_REGISTRY_PATH: join(directory, 'registry'),
      WRANGLER_LOG_PATH: join(directory, 'logs'),
      VITE_WEB_ORIGIN: web,
      VITE_API_ORIGIN: api,
    };
    let apiState = join(directory, 'api-state');
    const webProject = await stageWeb(root, directory);
    const literal = (path: string) => JSON.stringify(path.replaceAll('\\', '/'));
    const config = join(directory, 'api.toml');
    const template = await readFile(join(root, 'e2e/wrangler.toml'), 'utf8');
    await writeFile(
      config,
      template
        .replace(/^main = .+$/m, 'main = ' + literal(join(root, 'e2e/worker.ts')))
        .replace(
          /^migrations_dir = .+$/m,
          'migrations_dir = ' + literal(join(root, 'apps/api/src/db/migrations')),
        )
        .replace(/^WEB_ORIGIN = .+$/m, 'WEB_ORIGIN = ' + literal(web))
        .replace(/^API_ORIGIN = .+$/m, 'API_ORIGIN = ' + literal(api))
        .replace(/^DECODER_ORIGIN = .+$/m, 'DECODER_ORIGIN = ' + literal(decoderOrigin)),
    );
    migrateSynthetic(api, config, apiState);
    const webConfig = join(webProject, 'wrangler.toml');
    await writeFile(
      webConfig,
      (await readFile(join(root, 'apps/web/wrangler.toml'), 'utf8'))
        .replace(/^main = .+$/m, 'main = ' + literal(join(root, 'apps/web/worker.ts')))
        .replace(/^API_ORIGIN = .+$/m, 'API_ORIGIN = ' + literal(api))
        .replace(/^WEB_ORIGIN = .+$/m, 'WEB_ORIGIN = ' + literal(web))
        .replace('workers_dev = true', 'workers_dev = false'),
    );
    const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
    function run(args: string[], cwd: string) {
      const child = spawn(process.execPath, args, {
        cwd,
        stdio: 'ignore',
        env: environment,
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
      children.push(child);
      return child;
    }
    async function build(args: string[], stage: string, project = webProject) {
      const child = run(args, project);
      const code = await new Promise<number | null>((ok, fail) =>
        child.once('error', fail).once('exit', ok),
      );
      if (code !== 0) throw new Error('Synthetic build failed during ' + stage + '.');
    }
    const webRequire = createRequire(join(root, 'apps/web/package.json'));
    const router = join(dirname(webRequire.resolve('@react-router/dev/package.json')), 'bin.js');
    await build([router, 'build'], 'React Router prerender');
    for (const script of ['sitemap', 'security'])
      await build(
        ['--import', pathToFileURL(require.resolve('tsx')).href, 'scripts/' + script + '.ts'],
        script,
      );
    async function serve(
      reservation: Server,
      origin: string,
      configFile: string,
      persistence: string,
      prebuilt = false,
    ) {
      await close(reservation);
      return run(
        [
          wrangler,
          'dev',
          ...(prebuilt ? ['--no-bundle'] : []),
          '--config',
          configFile,
          '--persist-to',
          persistence,
          '--port',
          new URL(origin).port,
          '--ip',
          '127.0.0.1',
          '--inspector-port',
          '0',
          '--log-level',
          'error',
        ],
        directory,
      );
    }
    const workers = [
      await serve(apiPort, api, config, apiState),
      await serve(webPort, web, webConfig, join(directory, 'web-state')),
    ];
    // The API's bootstrap needs seeded content. The loopback-only clock is readable on a fresh DB.
    async function ready(legacy = false) {
      for (let tries = 0; tries < 100; tries++) {
        if (workers.some((child) => child.exitCode !== null || child.signalCode !== null))
          throw new Error('An isolated Worker exited during startup.');
        const healthy = await Promise.all(
          [web + '/robots.txt', api + (legacy ? '/__test/messages' : '/__test/clock')].map((url) =>
            fetch(url, {
              headers: { 'X-Synthetic-Test': 'local-only' },
              signal: AbortSignal.timeout(1000),
            })
              .then((r) => r.ok)
              .catch(() => false),
          ),
        );
        if (healthy.every(Boolean)) return;
        await delay(200);
      }
      throw new Error('Isolated Worker startup timed out.');
    }
    async function openFixtureBindings() {
      const { getPlatformProxy } = await import('wrangler');
      return getPlatformProxy<Env>({
        configPath: config,
        envFiles: [],
        remoteBindings: false,
        persist: { path: join(apiState, 'v3') },
      });
    }
    async function recoverFixture(now: Date) {
      await stopProcess(workers[0]!);
      const { createBackup, restoreBackup, reopenAfterRestore } =
        await import('../apps/api/src/services/backup');
      const proxy = await openFixtureBindings();
      try {
        const copy = await createBackup(proxy.env, now);
        await restoreBackup(proxy.env, copy, now);
        await reopenAfterRestore(proxy.env);
      } finally {
        await proxy.dispose();
      }
      workers[0] = await serve(apiPort, api, config, apiState);
      await ready();
    }
    async function captureSessionApi() {
      const { archiveFixtureModule, inspectFixtureShares, checkFixtureRetirement } =
        await import('./session-rotation-fixture');
      const { retireSessionGeneration } = await import('../apps/api/src/services/sessionShare');
      const rotationDir = await mkdtemp(join(directory, 'rotation-'));
      const archive = join(rotationDir, 'session-api.mjs');
      const upload = join(rotationDir, 'session-upload.multipart');
      const archivedConfig = join(rotationDir, 'archived-api.toml');
      const manifest = join(rotationDir, 'session-rotation.json');
      const originalConfig = await readFile(config, 'utf8');
      await build(
        [wrangler, 'deploy', '--dry-run', '--config', config, '--outfile', upload],
        'capture of the local API',
      );
      await archiveFixtureModule(upload, archive);
      const digest = async () =>
        createHash('sha256')
          .update(await readFile(archive))
          .digest('hex');
      const captured = await digest();
      const selectArchive = (contents: string) =>
        contents.replace(/^main = .+$/m, 'main = ' + literal(archive));
      await writeFile(archivedConfig, selectArchive(originalConfig));
      await stopProcess(workers[0]!);
      workers[0] = await serve(apiPort, api, archivedConfig, apiState, true);
      await ready();

      async function closePair() {
        await Promise.all(workers.map(stopProcess));
      }
      async function startPair(apiConfig: string) {
        workers[0] = await serve(apiPort, api, apiConfig, apiState, apiConfig === archivedConfig);
        workers[1] = await serve(webPort, web, webConfig, join(directory, 'web-state'));
        await ready();
      }
      const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
      const originalBinding = hash(selectArchive(originalConfig));
      type RotationRecord = {
        generation: string;
        captured: string;
        at: string;
        earliestDeadline: number;
        retiredConfigDigest: string;
        approvedConfigDigest: string;
      };
      const readRecord = async (): Promise<RotationRecord> =>
        JSON.parse(await readFile(manifest, 'utf8'));
      async function rotate(clients: readonly [string, string], now: Date) {
        await closePair();
        const proxy = await openFixtureBindings();
        try {
          let record = await readRecord().catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return undefined;
          });
          if (!record) {
            const evidence = await inspectFixtureShares(proxy.env.DB, clients, now);
            const approvedConfig = originalConfig.replace(
              /^AUTH_KEY = .+$/m,
              'AUTH_KEY = ' + JSON.stringify(randomBytes(32).toString('hex')),
            );
            if (approvedConfig === originalConfig) throw new Error('Missing local signing binding');
            record = {
              ...evidence,
              captured,
              at: now.toISOString(),
              retiredConfigDigest: originalBinding,
              approvedConfigDigest: hash(selectArchive(approvedConfig)),
            };
            await writeFile(archivedConfig, selectArchive(approvedConfig));
            await writeFile(config, approvedConfig);
            await writeFile(manifest + '.tmp', JSON.stringify(record));
            await rename(manifest + '.tmp', manifest);
          }
          if (
            hash(await readFile(archivedConfig)) !== record.approvedConfigDigest ||
            hash(selectArchive(await readFile(config, 'utf8'))) !== record.approvedConfigDigest
          )
            throw new Error('Unexpected rotation configuration');
          await retireSessionGeneration(proxy.env.DB, record.generation, new Date(record.at));
          await checkFixtureRetirement(proxy.env.DB, record.generation, 2);
        } finally {
          await proxy.dispose();
        }
        await startPair(config);
      }
      async function checkRetirement(generation: string, responses?: RecoveredSessionResponses) {
        const proxy = await openFixtureBindings();
        try {
          await checkFixtureRetirement(proxy.env.DB, generation, 2, responses);
        } finally {
          await proxy.dispose();
        }
      }
      async function rollback(binding: 'captured' | 'approved') {
        await closePair();
        const record = await readRecord();
        await checkRetirement(record.generation);
        const archivedBinding = hash(await readFile(archivedConfig));
        const requested = binding === 'captured' ? originalBinding : archivedBinding;
        if (requested === record.retiredConfigDigest) throw new Error('Retired signing generation');
        if ((await digest()) !== record.captured || requested !== record.approvedConfigDigest)
          throw new Error('Captured API or approved configuration changed');
        try {
          await startPair(archivedConfig);
          const response = await fetch(api + '/__test/clock', {
            headers: { 'X-Synthetic-Test': 'local-only' },
          });
          const clock = (await response.json()) as { now: string };
          if (
            !response.ok ||
            clock.now !== record.at ||
            !(Date.parse(clock.now) < record.earliestDeadline)
          )
            throw new Error('Recovered clock cannot establish unexpired fixture proofs');
        } catch (error) {
          await closePair();
          throw error;
        }
      }
      async function checkRecoveredAccess(responses: RecoveredSessionResponses) {
        const { generation } = await readRecord();
        await checkRetirement(generation, responses);
      }
      return { rotate, rollback, checkRecoveredAccess };
    }
    async function servePreviousContact(mode: 'web' | 'original' | 'bounded' = 'web') {
      const revision = 'bfed491b7ad99422e07d10e144a664737dfddd3a';
      const prior = await mkdtemp(join(directory, 'previous-'));
      const source = join(prior, 'source');
      const archive = spawnSync(
        'git',
        [
          'archive',
          '--format=zip',
          revision,
          'apps/api/src',
          'apps/api/package.json',
          'e2e/worker.ts',
          'e2e/adapter.ts',
          'e2e/performance-data.ts',
          'e2e/wrangler.toml',
          'scripts/local-target.ts',
          'apps/web/app',
          'apps/web/worker.ts',
          'apps/web/wrangler.toml',
          'apps/web/public',
          'apps/web/package.json',
          'apps/web/react-router.config.ts',
          'apps/web/vite.config.ts',
          'apps/web/tsconfig.json',
          'apps/web/scripts',
          'apps/web/assets/logo-320.webp',
          'apps/web/assets/logo-640.webp',
          'package.json',
          'tsconfig.base.json',
          'scripts/security-headers.ts',
          'packages/shared/package.json',
          'packages/shared/src',
        ],
        { cwd: root, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      );
      if (archive.status !== 0)
        throw new Error(
          'The recorded 001 source commit is required for the previous Contact build.',
        );
      for (const [path, bytes] of Object.entries(unzipSync(archive.stdout))) {
        if (path.endsWith('/')) continue;
        const file = join(source, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, bytes);
      }
      const sharedModules = join(source, 'packages/shared/node_modules');
      await mkdir(sharedModules);
      for (const name of Object.keys(
        JSON.parse(await readFile(join(source, 'packages/shared/package.json'), 'utf8'))
          .dependencies,
      )) {
        await symlink(
          await realpath(join(root, 'packages/shared/node_modules', name)),
          join(sharedModules, name),
          'junction',
        );
      }
      if (mode === 'bounded') await stagePredecessor(root, source);
      const project = await stageWeb(root, join(prior, 'build'), source);
      await build([router, 'build'], 'previous Contact bundle', project);
      for (const script of ['sitemap', 'security'])
        await build(
          ['--import', pathToFileURL(require.resolve('tsx')).href, 'scripts/' + script + '.ts'],
          'previous Contact ' + script,
          project,
        );
      const previousConfig = join(project, 'wrangler.toml');
      await writeFile(
        previousConfig,
        (await readFile(join(source, 'apps/web/wrangler.toml'), 'utf8'))
          .replace(/^main = .+$/m, 'main = ' + literal(join(source, 'apps/web/worker.ts')))
          .replace('workers_dev = true', 'workers_dev = false'),
      );
      async function switchWeb(nextConfig: string, legacy = false) {
        await stopProcess(workers[1]!);
        workers[1] = await serve(webPort, web, nextConfig, join(directory, 'web-state'));
        await ready(legacy);
      }
      if (mode === 'web') {
        await switchWeb(previousConfig);
        return () => switchWeb(webConfig);
      }
      const apiRoot = join(source, 'apps/api');
      const { dependencies } = JSON.parse(await readFile(join(apiRoot, 'package.json'), 'utf8'));
      for (const name of Object.keys(dependencies)) {
        const dest = join(apiRoot, 'node_modules', name);
        await mkdir(dirname(dest), { recursive: true });
        const dep =
          name === '@radiant/shared'
            ? join(source, 'packages/shared')
            : join(root, 'apps/api/node_modules', name);
        await symlink(await realpath(dep), dest, 'junction');
      }
      const previousApi = join(source, 'e2e/wrangler.toml');
      await writeFile(
        previousApi,
        (await readFile(previousApi, 'utf8'))
          .replace(/^WEB_ORIGIN = .+$/m, 'WEB_ORIGIN = ' + literal(web))
          .replace(/^API_ORIGIN = .+$/m, 'API_ORIGIN = ' + literal(api)),
      );
      // Instrument only the archived synthetic provider. Leave the original handlers intact.
      const provider = join(source, 'e2e/worker.ts');
      await writeFile(
        provider,
        (await readFile(provider, 'utf8'))
          .replace('http://127.0.0.1:8790/validate', decoderOrigin + '/validate')
          .replace('let sent:', 'let attempts = 0;\nlet sent:')
          .replace('sent = [];', 'sent = []; attempts = 0;')
          .replace("if (url.endsWith('/messages/send')) {", '$& attempts++;')
          .replace('count: sent.length', 'attempts, count: sent.length'),
      );
      apiState = join(prior, 'api-state');
      migrateSynthetic(api, previousApi, apiState);
      await stopProcess(workers[0]!);
      workers[0] = await serve(apiPort, api, previousApi, apiState);
      await switchWeb(previousConfig, true);
      const reset = await fetch(api + '/__test/reset', {
        method: 'POST',
        headers: { 'X-Synthetic-Test': 'local-only' },
      });
      if (!reset.ok) throw new Error('Failed to seed 001 storage.');
      return async () => {
        await stopProcess(workers[0]!);
        migrateSynthetic(api, config, apiState);
        workers[0] = await serve(apiPort, api, config, apiState);
        await switchWeb(webConfig);
      };
    }
    return { web, api, ready, stop, recoverFixture, captureSessionApi, servePreviousContact };
  } catch (error) {
    await stop();
    throw error;
  }
}
