import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

// Resolve the release dependencies from this checkout so they keep their own
// shared validators. The archived request handlers retain the 001 DTOs.
export function stageRollbackApi(root: string, archived: string) {
  const origin = join(root, 'apps/api/src');
  const destination = join(archived, 'apps/api/src');
  const file = join(destination, 'index.ts');
  let source = readFileSync(file, 'utf8');
  const current = relative(destination, origin).replaceAll('\\', '/');
  const modulePath = (path: string) => JSON.stringify(current + '/' + path);
  const change = (from: string, to: string) => {
    if (source.split(from).length !== 2) throw Error('Unexpected 001 API entry');
    source = source.replace(from, () => to);
  };
  change(
    "c.set('requestId', crypto.randomUUID())",
    "c.set('requestId', c.env.releaseOperationId ?? crypto.randomUUID())",
  );
  change("from './scheduled';", 'from ' + modulePath('scheduled') + ';');
  change(
    "from './services/scheduledOperations';",
    'from ' + modulePath('services/scheduledOperations') + ';',
  );
  change(
    'export default { fetch: app.fetch, scheduled };',
    [
      'import { withWriteAdmission } from ' + modulePath('services/writeAdmission') + ';',
      'export { ReleaseOperations } from ' + modulePath('releaseOperations') + ';',
      'export default { scheduled, fetch(request, env, ctx) {',
      '  return withWriteAdmission(request, env, bindings => app.fetch(request, bindings, ctx));',
      '} };',
    ].join('\n'),
  );
  writeFileSync(file, source);
  copyFileSync(join(origin, 'services/mutation.ts'), join(destination, 'services/mutation.ts'));
}

function editor(archived: string) {
  function amend(path: string, changes: readonly [string, string][]) {
    const file = join(archived, path);
    let source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    for (const [before, after] of changes) {
      if (source.split(before).length !== 2) throw new Error('Unexpected 001 source in ' + path);
      source = source.replace(before, () => after);
    }
    writeFileSync(file, source);
  }
  return amend;
}

export function stagePredecessorFeeds(archived: string) {
  const amend = editor(archived);
  const api = 'apps/api/src/';
  amend(api + 'routes/public.ts', [
    [
      "app.get('/bootstrap', async (c) => {",
      "for (const path of ['/bootstrap','/001/bootstrap']) app.get(path, async (c) => {",
    ],
    [
      'return c.json(body);',
      "return c.json(c.req.path === '/public/001/bootstrap' ? body : { ...body, gallery: [] });",
    ],
  ]);
  amend(api + 'services/bulkReads.ts', [
    [
      "path === '/public/bootstrap'",
      "path === '/public/bootstrap' || path === '/public/001/bootstrap'",
    ],
  ]);
}

// Apply only to an isolated checkout of the recorded 001 release. Stop on source drift.
export async function stagePredecessor(root: string, archived: string) {
  const web = 'apps/web/app/';
  const feed = '/public/001/bootstrap';
  stagePredecessorFeeds(archived);
  const amend = editor(archived);
  // Use the same freshness timer and stale response checks as V1 with 001's schema.
  const provider = web + 'lib/publicContent.ts';
  const bounded = (await readFile(join(root, provider), 'utf8'))
    .replaceAll('v1BootstrapSchema', 'bootstrapSchema')
    .replaceAll('V1Bootstrap', 'PublicBootstrap')
    .replace('@radiant/shared/schemas/content', '@radiant/shared')
    .replace('/public/v1/bootstrap', feed);
  if (!bounded.includes(feed) || bounded.includes('/public/bootstrap'))
    throw new Error('Unexpected publication provider');
  await writeFile(join(archived, provider), bounded);
  amend(web + 'lib/bootstrapScript.ts', [
    ['/public/bootstrap', feed],
    ['AbortSignal.timeout(10000)', 'AbortSignal.timeout(2000)'],
  ]);
  for (const route of ['banners', 'content'])
    amend(web + 'routes/admin/' + route + '.tsx', [['/public/bootstrap', feed]]);
  // Keep the original form instance and its in-flight request, including the receipt hold.
  amend(web + 'routes/public/contact.tsx', [
    ['{ data, error, refresh }', '{ data, error, refresh, lastEmail }'],
    ['data?.config.publicContactEmail ||', 'data?.config.publicContactEmail || lastEmail ||'],
    ['{data ? (', '{data || lastEmail ? ('],
    [
      '<InquiryForm config={data.config} refresh={refresh} />',
      `<>
      {error && <div className="status-panel">
        <p role="status">{error}</p>
        <button onClick={() => void refresh()}>Load the form again</button>
      </div>}
      <InquiryForm config={data?.config ?? {
        publicContactEmail: email, timezone: 'America/New_York', shootLocations: [], referralSources: [],
      }} refresh={refresh} unavailable={Boolean(error)} />
    </>`,
    ],
  ]);
  amend(web + 'components/forms/InquiryForm.tsx', [
    ['  config,\n  refresh,', '  config,\n  unavailable,\n  refresh,'],
    ['  config: PublicConfig;', '  config: PublicConfig;\n  unavailable: boolean;'],
    ["const locked = state !== 'idle';", "const locked = unavailable || state !== 'idle';"],
    ["if (busy.current || state !== 'idle') return;", 'if (busy.current || locked) return;'],
    ["{state === 'idle' && (", '{!locked && ('],
    ['disabled={!acknowledged}', 'disabled={unavailable || !acknowledged}'],
  ]);
}
