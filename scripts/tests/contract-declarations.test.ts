import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { selectPerformanceReads } from '../../e2e/performance-inventory';
import {
  checkApplicableDeclarations,
  type ContractDocument,
} from '../../apps/api/tests/helpers/contracts';
const historical = parse(
  readFileSync('specs/001-radiant-images-website/contracts/openapi.yaml', 'utf8'),
) as ContractDocument;
const document = parse(
  readFileSync('specs/002-radiant-images-v1-intent/contracts/openapi.yaml', 'utf8'),
) as ContractDocument;
const inheritedReads = Object.entries(historical.paths)
  .filter(
    ([path, item]) => item.get && !path.startsWith('/auth/google/') && !path.startsWith('/images/'),
  )
  .map(([path]) => path);
const foundationReads = [
  '/public/001/bootstrap',
  '/public/v1/bootstrap',
  '/admin/faq',
  '/admin/pages/{page}',
];
const us1Reads = ['/admin/clients/{id}/session-share'];
const releaseReads = ['/admin/categories', '/admin/testimonials', '/admin/site-content'];
test.each([
  ['foundation', foundationReads],
  ['us1', [...foundationReads, ...us1Reads]],
  ['release', [...foundationReads, ...us1Reads, ...releaseReads]],
  [undefined, [...foundationReads, ...us1Reads, ...releaseReads]],
] as const)(
  'the %s performance inventory covers the assigned GETs and every supported copy page',
  (profile, additions) => {
    const reads = selectPerformanceReads({ historical, candidate: document, profile });
    expect([...new Set(reads.map((r) => r.template))].sort()).toEqual(
      [...inheritedReads, ...additions].sort(),
    );
    expect(
      reads
        .filter((r) => r.template === '/admin/pages/{page}')
        .map((r) => r.path)
        .sort(),
    ).toEqual(['about', 'family', 'maternity', 'newborn'].map((page) => '/admin/pages/' + page));
    expect(new Set(reads.map((r) => r.path)).size).toBe(reads.length);
  },
);
test('an unrecognized inventory profile fails before sampling', () => {
  expect(() =>
    selectPerformanceReads({ historical, candidate: document, profile: 'partial' }),
  ).toThrow(/profile/i);
});
test.each(['missing inherited GET', 'unassigned candidate GET'])(
  '%s fails even at foundation',
  (defect) => {
    const candidate = structuredClone(document);
    if (defect === 'missing inherited GET') delete candidate.paths['/pricing']!.get;
    else candidate.paths['/new-read'] = { get: candidate.paths['/pricing']!.get };
    expect(() => selectPerformanceReads({ historical, candidate, profile: 'foundation' })).toThrow(
      defect === 'missing inherited GET' ? /\/pricing/ : /\/new-read/,
    );
  },
);
test('each operation declares all applicable validation, auth, body-size, rate, dependency and maintenance errors', () => {
  expect(() => checkApplicableDeclarations(document)).not.toThrow();
  for (const [path, method, status] of [
    ['/admin/config', 'put', '502'],
    ['/admin/gallery', 'post', '413'],
    ['/admin/clients/{id}/emails', 'post', '504'],
    ['/admin/clients/{id}', 'get', '404'],
    ['/admin/templates', 'get', '401'],
    ['/admin/templates', 'get', '403'],
    ['/inquiries', 'post', '400'],
    ['/inquiries', 'post', '429'],
    ['/public/bootstrap', 'get', '500'],
    ['/public/bootstrap', 'get', '503'],
  ]) {
    const broken = structuredClone(document);
    const operation = broken.paths[path!]![method!] as { responses: Record<string, unknown> };
    delete operation.responses[status!];
    expect(() => checkApplicableDeclarations(broken)).toThrow();
  }
});

test.each([
  ...[
    'pricing',
    'faq',
    'categories',
    'testimonials',
    'home',
    'page-descriptions',
    'social-links',
    'pages/{page}',
  ].flatMap((section) => ['412', '428'].map((status) => [`/admin/${section}`, 'put', status])),
  ...['', '/session-share', '/session-details'].map((suffix) => [
    `/admin/clients/{id}${suffix}`,
    'put',
    '409',
  ]),
  ...['401', '403'].map((status) => ['/admin/site-content', 'get', status]),
  ...['429', '502', '504'].map((status) => ['/client-session/request-code', 'post', status]),
])('a missing %s %s %s declaration invalidates the V1 contract', (path, method, status) => {
  expect(() => checkApplicableDeclarations(document)).not.toThrow();
  const altered = structuredClone(document);
  const op = altered.paths[path!]![method!] as { responses: Record<string, unknown> };
  expect(op.responses).toHaveProperty(status!);
  delete op.responses[status!];
  expect(() => checkApplicableDeclarations(altered)).toThrow();
});
