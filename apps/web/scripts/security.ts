import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { securityHeaders } from '../../../scripts/security-headers';
import { marketingPaths } from '../app/lib/marketingPaths';
import { routeMetadata } from '../app/lib/metadata';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findDuplicatePageDescriptions } from '@radiant/shared';
const documents: string[] = [];
async function walk(path: string) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name);
    if (entry.isDirectory()) await walk(file);
    else if (entry.name.endsWith('.html')) documents.push(await readFile(file, 'utf-8'));
  }
}
await walk('build/client');
if (documents.length < marketingPaths.length + 1)
  throw new Error('Missing public prerenders or SPA fallback');
const titles = new Set<string>();
const descriptions: Record<string, string> = {};
for (const path of marketingPaths) {
  const html = await readFile(join('build/client', path, 'index.html'), 'utf8');
  const { title, description } = routeMetadata(path);
  const expectedTitle = renderToStaticMarkup(createElement('title', null, title));
  const expectedDescription = renderToStaticMarkup(
    createElement('meta', { name: 'description', content: description }),
  );
  if (
    titles.has(title) ||
    description.length < 50 ||
    description.length > 160 ||
    !html.includes(expectedTitle) ||
    !html.includes(expectedDescription)
  )
    throw new Error('Marketing metadata missing, repeated or incorrect at ' + path);
  titles.add(title);
  descriptions[path] = description;
}
if (findDuplicatePageDescriptions(descriptions, {}).length)
  throw new Error('Marketing descriptions must be distinct across all eight pages.');
const headers = securityHeaders(documents, process.env.VITE_API_ORIGIN || 'http://127.0.0.1:8787');
const template = await readFile('public/_headers', 'utf-8');
await writeFile(
  'build/client/_headers',
  template.replace('__BUILD_CSP__', headers['Content-Security-Policy']!),
);
await writeFile('build/client/security-policy.json', JSON.stringify(headers));
