import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

export async function stageWeb(root: string, directory: string, sources = root) {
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

// Browser qualification and rollback packaging must start with the same application.
export async function extractPredecessor(root: string, prior: string) {
  const revision = 'bfed491b7ad99422e07d10e144a664737dfddd3a';
  const source = join(prior, 'source');
  const archive = spawnSync(
    'git',
    [
      'archive',
      '--format=zip',
      revision,
      'apps/api/src',
      'apps/api/package.json',
      'apps/api/wrangler.toml',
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
    throw new Error('The recorded 001 source commit is required for the previous Contact build.');
  for (const [path, bytes] of Object.entries(unzipSync(archive.stdout))) {
    if (path.endsWith('/')) continue;
    const file = join(source, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  const sharedModules = join(source, 'packages/shared/node_modules');
  await mkdir(sharedModules);
  for (const name of Object.keys(
    JSON.parse(await readFile(join(source, 'packages/shared/package.json'), 'utf8')).dependencies,
  )) {
    await symlink(
      await realpath(join(root, 'packages/shared/node_modules', name)),
      join(sharedModules, name),
      'junction',
    );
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
  return source;
}
