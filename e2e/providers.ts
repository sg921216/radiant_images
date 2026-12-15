import type { Page, BrowserContext, APIRequestContext } from '@playwright/test';
export function apiOrigin() {
  const origin = process.env.VITE_API_ORIGIN;
  if (!origin) throw new Error('Missing application worker API origin.');
  return origin;
}
export function webOrigin() {
  const origin = process.env.VITE_WEB_ORIGIN;
  if (!origin) throw new Error('Missing application worker web origin.');
  return origin;
}
export async function publishDiscovery(
  request: APIRequestContext,
  action: string,
  surface?: string,
) {
  const response = await request.post(apiOrigin() + '/__test/discovery', {
    headers: { 'X-Synthetic-Test': 'local-only' },
    data: { action, surface },
  });
  if (response.status() !== (action === 'invalid-hero' ? 409 : 200)) {
    throw new Error('Discovery fixture failed during ' + action + ' (' + response.status() + ').');
  }
}
export async function syntheticCaptcha(page: Page | BrowserContext, readinessDelay = 0) {
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (route) =>
    (async () => {
      if (readinessDelay) await new Promise((resolve) => setTimeout(resolve, readinessDelay));
      await route.fulfill({
        contentType: 'application/javascript',
        body: `(() => {
 let count=0;const widgets=new Map();window.turnstile={render(element,options){const id='synthetic-'+(++count);const button=document.createElement('button');button.type='button';button.textContent='Complete test verification';button.onclick=()=>{options.callback('synthetic-captcha-'+id);button.disabled=true;};element.appendChild(button);widgets.set(id,element);return id;},remove(id){widgets.get(id)?.replaceChildren();widgets.delete(id);},reset(id){const element=widgets.get(id);if(element)element.querySelector('button').disabled=false;},getResponse(){return 'synthetic-captcha';},isExpired(){return false;}};const script=document.currentScript;const callback=new URL(script.src).searchParams.get('onload');if(callback&&window[callback])window[callback]();})();`,
      });
    })(),
  );
}
export async function control(request: APIRequestContext, value: Record<string, unknown>) {
  const response = await request.post(apiOrigin() + '/__test/control', {
    headers: { 'X-Synthetic-Test': 'local-only' },
    data: value,
  });
  if (!response.ok()) throw new Error('Synthetic provider control failed');
}
export async function sentCount(request: APIRequestContext) {
  const response = await request.get(apiOrigin() + '/__test/messages', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  return ((await response.json()) as { count: number }).count;
}
export async function signInOwner(page: Page, request: APIRequestContext) {
  const grant = await request.post(apiOrigin() + '/__test/grant', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  const { code } = (await grant.json()) as { code: string };
  await page.goto(`/admin/callback#code=${encodeURIComponent(code)}`);
  await page.waitForURL('**/admin');
}

export async function syntheticSessionCode(r: APIRequestContext, email: string) {
  const response = await r.get(apiOrigin() + '/__test/messages', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  const { messages } = (await response.json()) as { messages: string[] };
  for (const entry of messages.reverse()) {
    const raw: string = JSON.parse(entry).raw;
    const mime: string = Buffer.from(raw, 'base64url').toString('utf8');
    const [headers, body] = mime.split('\r\n\r\n');
    if (
      !headers?.split('\r\n').some((h) => h.toLowerCase() === 'to: ' + email.toLowerCase()) ||
      !body
    )
      continue;
    const plain = Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8');
    const code = plain.match(/\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/)?.[0];
    if (code) return code;
  }
  throw new Error('Expected a code in the intended synthetic mailbox');
}
