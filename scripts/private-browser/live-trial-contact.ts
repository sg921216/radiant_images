import type { Page as WorkerPage, Route as WorkerRoute } from '@cloudflare/playwright';
import type { Page, Route } from '@playwright/test';
import { observeTrialContact } from './trial-contact';
import { matchesTrialForm, trialExample } from './inquiry-cases';

type BrowserTarget = {
  web: string;
  api: string;
  webVersion: string;
  readWeb: (request: Request) => Promise<Response>;
  readApi: (request: Request) => Promise<Response>;
  submit: (request: Request, browserStartedAt?: string) => Promise<Response>;
};

export async function submitTrialContact(
  page: Page | WorkerPage,
  target: BrowserTarget,
  candidate: string,
  caseId: string,
) {
  // The browser originates the request. Only the two private origins are transported
  // through service bindings. The challenge runs with its normal external provider.
  await page.context().route('**/*', async (route: Route | WorkerRoute) => {
    const browserRequest = route.request();
    const url = new URL(browserRequest.url());
    if (url.origin === 'https://challenges.cloudflare.com') return route.continue();
    if (url.origin !== target.web && url.origin !== target.api) return route.abort();
    const method = browserRequest.method();
    const send = url.href === target.api + '/inquiries' && method === 'POST';
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !send) return route.abort();
    if (
      send &&
      (page.url() !== target.web + '/contact' ||
        browserRequest.frame() !== page.mainFrame() ||
        !matchesTrialForm(caseId, browserRequest.postDataJSON() ?? {}))
    )
      return route.abort();
    const request = new Request(url, {
      method,
      headers: browserRequest.headers(),
      body: send ? browserRequest.postData() : null,
      redirect: 'manual',
    });
    let response;
    try {
      response = await (send
        ? target.submit(request)
        : url.origin === target.web
          ? target.readWeb(request)
          : target.readApi(request));
    } catch {
      return route.abort();
    }
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  const document = await page.goto(target.web + '/contact');
  if (
    document?.status() !== 200 ||
    (await document.headerValue('X-Trial-Web-Version')) !== target.webVersion
  )
    throw Error('Contact was served by a different candidate');
  const { fields, session } = trialExample(caseId);
  await page.getByLabel('First name', { exact: true }).fill(caseId);
  await page.getByLabel('Last name', { exact: true }).fill(String(fields.lastName));
  await page.getByLabel('Email address', { exact: true }).fill(String(fields.email));
  const category = page.getByLabel('Session type', { exact: true });
  await category.selectOption({ label: session });
  if (fields.childrenParticipating) await page.getByLabel('Children are participating').check();
  for (const [key, value] of Object.entries(fields)) {
    if (['firstName', 'lastName', 'email', 'sessionTypeId', 'childrenParticipating'].includes(key))
      continue;
    const field = page.locator('form[aria-label="Photography inquiry"] [name="' + key + '"]');
    if (['contactMethod', 'shootLocation', 'referralSource'].includes(key))
      await field.selectOption(String(value));
    else await field.fill(String(value));
  }
  if ((await category.inputValue()) !== fields.sessionTypeId)
    throw Error('Unexpected session selection');
  return await observeTrialContact(page, target, caseId, candidate, () =>
    page.getByRole('button', { name: 'Send inquiry' }).click(),
  );
}
