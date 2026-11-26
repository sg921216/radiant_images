import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { localImageServer } from './local-image-server';
import { migrateSynthetic } from './test-setup';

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
async function stageWeb(root: string, directory: string) {
  const project = join(directory, 'apps/web'),
    source = join(root, 'apps/web');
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
    await cp(join(root, file), join(directory, file));
  // Individual dependency links keep Vite's writable node_modules caches worker-local.
  const pkg = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const dest = join(project, 'node_modules', name);
    await mkdir(dirname(dest), { recursive: true });
    await symlink(await realpath(join(source, 'node_modules', name)), dest, 'junction');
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
    const apiState = join(directory, 'api-state');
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
    async function build(args: string[], stage: string) {
      const child = run(args, webProject);
      const code = await new Promise<number | null>((ok, fail) =>
        child.once('error', fail).once('exit', ok),
      );
      if (code !== 0) throw new Error('Synthetic web build failed during ' + stage + '.');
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
    ) {
      await close(reservation);
      return run(
        [
          wrangler,
          'dev',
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
    async function ready() {
      for (let tries = 0; tries < 100; tries++) {
        if (workers.some((child) => child.exitCode !== null || child.signalCode !== null))
          throw new Error('An isolated Worker exited during startup.');
        const healthy = await Promise.all(
          [web, api + '/__test/clock'].map((url) =>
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
    return { web, api, ready, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
