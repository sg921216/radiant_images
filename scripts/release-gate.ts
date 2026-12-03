import { isIP } from 'node:net';
function publicDomain(hostname: string) {
  const host = hostname.toLowerCase();
  return (
    host.includes('.') &&
    !isIP(host) &&
    !/[[\]:]/.test(host) &&
    !/(^|\.)(localhost|local|invalid|test|example|example\.(com|net|org))$/.test(host)
  );
}
function checkTasks(feature: '001' | '002', source: string, sharing: boolean) {
  const required = Array.from(
    { length: feature === '001' ? 67 : 80 },
    (_, index) => 'T' + String(index + 1).padStart(3, '0'),
  );
  if (feature === '002') {
    for (const [parent, letters] of [
      ['T063', 'abcdefghijk'],
      ['T065', 'abcdefghijk'],
      ['T076', 'abcdefghijkl'],
    ] as const)
      for (const letter of letters) required.push(parent + letter);
  }
  const tasks = new Map<string, boolean>();
  for (const match of source.matchAll(/^[ \t]*- \[([ xX])\][ \t]+(T\d{3}[a-z]?)\b/gm)) {
    const id = match[2]!;
    if (tasks.has(id)) throw new Error(`Release blocked: ${feature} duplicates ${id}.`);
    tasks.set(id, match[1] !== ' ');
  }
  for (const id of required)
    if (!tasks.has(id)) throw new Error(`Release blocked: ${feature} is missing ${id}.`);
  for (const [id, done] of tasks) {
    const optional = feature === '002' && !sharing && (id === 'T072' || id === 'T073');
    if (!done && !optional) throw new Error(`Release blocked: ${feature} ${id} remains open.`);
  }
}

export function releaseGate(
  predecessor: string,
  values: Record<string, string | undefined>,
  candidate: string,
) {
  const sharing = values.SESSION_SHARING_ENABLED === 'true';
  checkTasks('001', predecessor, sharing);
  checkTasks('002', candidate, sharing);
  const applicationHosts = new Set<string>();
  for (const name of ['WEB_ORIGIN', 'API_ORIGIN']) {
    const value = values[name] ?? '',
      url = new URL(value);
    const hostname = url.hostname.replace(/\.$/, '');
    if (
      url.protocol !== 'https:' ||
      url.origin !== value ||
      url.username ||
      url.password ||
      !publicDomain(hostname)
    )
      throw new Error('Release requires exact public HTTPS origins.');
    if (hostname === 'radiantimagesct.com')
      throw new Error(
        'The branding site already uses radiantimagesct.com. Supply the bound application hostname.',
      );
    applicationHosts.add(hostname);
  }
  if (applicationHosts.size !== 2)
    throw new Error('Release requires two distinct application hostnames for the web UI and API.');
  const email = values.PUBLIC_CONTACT_EMAIL ?? '',
    siteKey = values.TURNSTILE_SITE_KEY ?? '';
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !publicDomain(email.split('@')[1] ?? '') ||
    /synthetic|replace-/i.test(email)
  )
    throw new Error('Release requires the approved monitored contact address.');
  if (siteKey.length < 10 || /0000000000|synthetic|replace-/i.test(siteKey))
    throw new Error('Release requires the configured public CAPTCHA key.');
  return sharing;
}
