import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Apply only to an isolated checkout of the recorded 001 release. Stop on source drift.
export async function stagePredecessor(root: string, archived: string) {
  async function amend(path: string, changes: readonly [string, string][]) {
    const file = join(archived, path);
    let source = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of changes) {
      if (source.split(before).length !== 2) throw new Error('Unexpected 001 source in ' + path);
      source = source.replace(before, () => after);
    }
    await writeFile(file, source);
  }
  const web = 'apps/web/app/';
  const api = 'apps/api/src/';
  const feed = '/public/001/bootstrap';
  await amend(api + 'routes/public.ts', [
    [
      "app.get('/bootstrap', async (c) => {",
      "for (const path of ['/bootstrap','/001/bootstrap']) app.get(path, async (c) => {",
    ],
    [
      'return c.json(body);',
      "return c.json(c.req.path === '/public/001/bootstrap' ? body : { ...body, gallery: [] });",
    ],
  ]);
  await amend(api + 'services/bulkReads.ts', [
    [
      "path === '/public/bootstrap'",
      "path === '/public/bootstrap' || path === '/public/001/bootstrap'",
    ],
  ]);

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
  await amend(web + 'lib/bootstrapScript.ts', [
    ['/public/bootstrap', feed],
    ['AbortSignal.timeout(10000)', 'AbortSignal.timeout(2000)'],
  ]);
  // Keep the original form instance and its in-flight request, including the receipt hold.
  await amend(web + 'routes/public/contact.tsx', [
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
  await amend(web + 'components/forms/InquiryForm.tsx', [
    ['  config,\n  refresh,', '  config,\n  unavailable,\n  refresh,'],
    ['  config: PublicConfig;', '  config: PublicConfig;\n  unavailable: boolean;'],
    ["const locked = state !== 'idle';", "const locked = unavailable || state !== 'idle';"],
    ["if (busy.current || state !== 'idle') return;", 'if (busy.current || locked) return;'],
    ["{state === 'idle' && (", '{!locked && ('],
    ['disabled={!acknowledged}', 'disabled={unavailable || !acknowledged}'],
  ]);
}
