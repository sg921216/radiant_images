// Independent acceptance inventory for the eight public documents and their asset aliases.
export const marketingPaths = [
  '/',
  '/maternity',
  '/newborn',
  '/family',
  '/about',
  '/faq',
  '/contact',
  '/portfolio',
];

export function documentAliases(path: string) {
  return path === '/'
    ? ['/index.html', '/index']
    : [path + '/', path + '/index.html', path + '/index'];
}
