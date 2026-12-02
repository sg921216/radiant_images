import type { Page, Request as BrowserRequest } from '@playwright/test';
import type { Page as WorkerPage, Request as WorkerRequest } from '@cloudflare/playwright';
import type { Dispatch } from '../live-mail-trial';

export async function observeTrialContact(
  page: Page | WorkerPage,
  origins: { web: string; api: string },
  caseId: string,
  candidateId: string,
  submit: () => Promise<void>,
): Promise<Dispatch> {
  const contact = new URL('/contact', origins.web);
  const target = new URL('/inquiries', origins.api);
  const onContact = () => {
    const current = new URL(page.url());
    return current.origin === contact.origin && current.pathname === contact.pathname;
  };
  if (!onContact()) throw Error('The protected browser must be on the candidate Contact form');
  const [request] = await Promise.all([
    page.waitForRequest((request: BrowserRequest | WorkerRequest) => {
      if (
        !onContact() ||
        request.url() !== target.href ||
        request.method() !== 'POST' ||
        request.serviceWorker() ||
        request.frame() !== page.mainFrame()
      )
        return false;
      return request.postDataJSON()?.firstName === caseId;
    }),
    submit(),
  ]);
  const response = await request.response();
  const requestId = await response?.headerValue('X-Request-Id');
  if (response?.status() !== 202 || !requestId) throw Error('No accepted Contact form response');
  return {
    caseId,
    candidateId,
    source: 'contact-form',
    requestId,
    startedAt: new Date(request.timing().startTime).toISOString(),
  };
}
