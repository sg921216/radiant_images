type Routes = { paths: Record<string, Record<string, unknown>> };

const foundation = [
  '/public/001/bootstrap',
  '/public/v1/bootstrap',
  '/admin/faq',
  '/admin/pages/{page}',
];
const us1 = [...foundation, '/admin/clients/{id}/session-share'];
const release = [...us1, '/admin/categories', '/admin/testimonials', '/admin/site-content'];
const profiles = new Map([
  ['foundation', foundation],
  ['us1', us1],
  ['release', release],
]);

function reads(document: Routes) {
  return Object.keys(document.paths).filter(
    (path) =>
      document.paths[path]!.get &&
      !path.startsWith('/auth/google/') &&
      !path.startsWith('/images/'),
  );
}
export function selectPerformanceReads(input: {
  historical: Routes;
  candidate: Routes;
  profile?: string | undefined;
}): { template: string; path: string }[] {
  const additions = profiles.get(input.profile ?? 'release');
  if (!additions) throw new Error('Unknown GET profile');
  const inherited = reads(input.historical);
  const assigned = new Set([...inherited, ...release]);
  const candidate = new Set(reads(input.candidate));
  for (const path of assigned) if (!candidate.has(path)) throw new Error('Missing GET ' + path);
  for (const path of candidate) if (!assigned.has(path)) throw new Error('Unassigned GET ' + path);
  return [...inherited, ...additions].flatMap((template) =>
    template === '/admin/pages/{page}'
      ? ['about', 'maternity', 'newborn', 'family'].map((page) => ({
          template,
          path: template.replace('{page}', page),
        }))
      : [{ template, path: template }],
  );
}
