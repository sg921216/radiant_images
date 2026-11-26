export const marketingPaths = [
  '/',
  '/maternity',
  '/newborn',
  '/family',
  '/about',
  '/faq',
  '/contact',
  '/portfolio',
] as const;

const documents = new Map<string, string>();
for (const path of marketingPaths) {
  const aliases =
    path === '/' ? ['/index.html', '/index'] : [path + '/', path + '/index.html', path + '/index'];
  for (const address of [path, ...aliases]) documents.set(address, path);
}

export const workerFirstPaths = ['/admin', '/admin/*', '/q/*', '/s/*', ...documents.keys()];
export function marketingDocument(path: string) {
  return documents.get(path);
}
export function isPrivatePath(path: string) {
  return /^\/(?:admin(?:\/|$)|[qs]\/)/.test(path);
}
