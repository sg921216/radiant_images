import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import {
  marketingPageSchema,
  pageDescriptionsSchema,
} from '../packages/shared/src/schemas/siteContent';
import { z } from '../packages/shared/src/validation';
import { checkDescriptions } from './release-owner';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const closure = z.object({
  releaseId: id,
  pauseId: id,
  databaseId: id,
  webOrigin: z.url(),
  apiOrigin: z.url(),
  webBlocked: z.literal(true),
  apiBlocked: z.literal(true),
  state: z.literal('paused'),
  queued: z.literal(0),
  active: z.literal(0),
  scheduledRuns: z.tuple([]),
  writes: z.object({
    state: z.literal('closed'),
    active: z.literal(0),
    outstanding: z.tuple([]),
  }),
});
const snapshot = z.discriminatedUnion('schema', [
  closure.extend({ schema: z.literal('0003'), overrides: z.null() }),
  closure.extend({
    schema: z.literal('0004'),
    overrides: z.partialRecord(marketingPageSchema, pageDescriptionsSchema.valueType),
  }),
]);

const status = closure.extend({ schema: z.enum(['0003', '0004']) });

// The protected runner supplies an operator status read, including the verified
// schema and both external block checks, and a read on that target's primary D1.
export async function readDescriptionSnapshot(target: {
  readClosure(): Promise<unknown>;
  first(sql: string): Promise<unknown>;
}) {
  try {
    const before = status.parse(await target.readClosure());
    let overrides: unknown = null;
    if (before.schema === '0004') {
      const row = await target.first('SELECT description_overrides FROM site_content WHERE id=1');
      overrides = JSON.parse(
        z.object({ description_overrides: z.string() }).parse(row).description_overrides,
      );
    } else {
      const row = await target.first(
        "SELECT COUNT(*) AS present FROM sqlite_schema WHERE name='site_content'",
      );
      z.object({ present: z.literal(0) }).parse(row);
    }
    const after = status.parse(await target.readClosure());
    if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Changed closure');
    return snapshot.parse({ ...before, overrides });
  } catch {
    throw Error(
      'Description preflight could not confirm the saved publication under the same closure.',
    );
  }
}

function elements(node: DefaultTreeAdapterTypes.ParentNode, tag: string) {
  return node.childNodes.filter(
    (child): child is DefaultTreeAdapterTypes.Element =>
      'tagName' in child && child.tagName === tag,
  );
}

// Parse the actual prerenders, including HTML entities. A rollback can have
// different defaults from the release tool's checkout.
function description(bytes: Buffer) {
  const document = parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const head = elements(elements(document, 'html')[0]!, 'head')[0]!;
  const descriptions = elements(head, 'meta').filter((meta) =>
    meta.attrs.some((a) => a.name === 'name' && a.value.toLowerCase() === 'description'),
  );
  if (descriptions.length !== 1) return undefined;
  return descriptions[0]!.attrs.find((a) => a.name === 'content')?.value;
}

export function preflightDescriptions(
  archive: string,
  assets: readonly { path: string; sha256: string }[],
  values: Record<string, string | undefined>,
) {
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(values.RELEASE_DESCRIPTION_SNAPSHOT!, 'utf8'));
  } catch {
    throw Error('Description preflight requires a readable snapshot.');
  }
  checkDescriptions(readPackagedDescriptions(archive, assets, values, input));
}

export function readPackagedDescriptions(
  archive: string,
  assets: readonly { path: string; sha256: string }[],
  values: Record<string, string | undefined>,
  input: unknown,
) {
  let defaults, overrides;
  try {
    const saved = snapshot.parse(input);
    if (
      saved.releaseId !== values.RELEASE_ID ||
      saved.pauseId !== values.RELEASE_PAUSE_ID ||
      saved.databaseId !== values.D1_DATABASE_ID ||
      saved.webOrigin !== values.WEB_ORIGIN ||
      saved.apiOrigin !== values.API_ORIGIN
    )
      throw Error('Different target or closure');
    overrides = saved.overrides ?? {};
    const entries = marketingPageSchema.options.map((page) => {
      const path = page === 'home' ? 'index.html' : page + '/index.html';
      const bytes = readFileSync(join(archive, 'assets', path));
      if (
        createHash('sha256').update(bytes).digest('hex') !==
        assets.find((a) => a.path === path)?.sha256
      )
        throw Error('Changed release asset');
      const copy = description(bytes);
      if (!copy?.trim()) throw Error('Missing default');
      return [page, copy] as const;
    });
    defaults = pageDescriptionsSchema.parse(Object.fromEntries(entries));
  } catch {
    // Do not include saved wording, private paths or raw database errors in CI.
    throw Error(
      'Description preflight requires all eight defaults and a matching drained target snapshot.',
    );
  }
  return { defaults, overrides };
}
