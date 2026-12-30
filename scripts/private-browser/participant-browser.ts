import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { chromium } from '@playwright/test';
import { apiOrigin, webOrigin } from './gateway';
import { participantRequest, observedSend, type Exercise } from './participant';

type Service = { fetch(request: Request): Promise<Response> };
// Only the tester service binding can read a synthetic message. No tester HTTP endpoint.
export async function listen(
  origin: string,
  exercise: Exercise,
  service: Service,
  onSend: (request: Request) => Promise<Response>,
) {
  const server = createServer(async (req, res) => {
    try {
      assert(req.url?.startsWith('/') && req.headers.host === new URL(origin).host);
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const key of [
        'accept',
        'origin',
        'authorization',
        'content-type',
        'if-match',
        'access-control-request-method',
        'access-control-request-headers',
        'user-agent',
        'sec-fetch-site',
        'sec-fetch-mode',
        'sec-fetch-dest',
      ]) {
        const value = req.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      const request = new Request(origin + req.url, {
        method: req.method ?? 'GET',
        headers,
        redirect: 'manual',
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      });
      const reply = await participantRequest(request, origin, exercise, async (forwarded) => {
        if (
          origin === apiOrigin &&
          forwarded.method === 'POST' &&
          ['/client-session/request-code', '/inquiries'].includes(new URL(forwarded.url).pathname)
        )
          return onSend(forwarded);
        return service.fetch(forwarded);
      });
      const outgoing = Object.fromEntries(reply.headers);
      for (const name of ['transfer-encoding', 'connection', 'content-length', 'content-encoding'])
        delete outgoing[name];
      const data = Buffer.from(await reply.arrayBuffer());
      res.writeHead(reply.status, outgoing).end(data);
    } catch {
      res.writeHead(502, { 'Cache-Control': 'no-store' }).end();
    }
  });
  server.listen(Number(new URL(origin).port), '127.0.0.1');
  await once(server, 'listening');
  return server;
}

type Services = { API: Service; WEB: Service; TESTER: Service };

// Separate disposable contexts, using the same gateway as a participant.
export async function checkInquiries(
  services: Services,
  recipient: string,
  checkRetry: boolean,
  stage: (step: string) => void,
  localFamilyJourney = false,
) {
  const servers: Server[] = [];
  const browser = await chromium.launch({ channel: 'chrome', headless: true, handleSIGINT: false });
  const { API, WEB, TESTER } = services;
  let expectedEmail = '';
  let receipts = 0;
  let submissions = 0;
  async function send(request: Request) {
    submissions++;
    return observedSend(
      (r) => TESTER.fetch(r),
      recipient,
      () => API.fetch(request),
      (body) => {
        assert(
          body.split('\n').includes('Email: ' + expectedEmail),
          'Unexpected synthetic inquiry',
        );
        receipts++;
      },
    );
  }
  try {
    servers.push(await listen(apiOrigin, 'desktop', API, send));
    servers.push(await listen(webOrigin, 'desktop', WEB, send));
    for (const retry of checkRetry ? [false, true] : [false]) {
      stage('private Contact form and test widget');
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      expectedEmail = 'check-' + crypto.randomUUID() + '@example.invalid';
      if (localFamilyJourney && !retry) {
        stage('local Home, Family and Connecticut service area');
        assert((await page.goto(webOrigin + '/'))?.status() === 200);
        await page.getByRole('link', { name: 'Family', exact: true }).first().click();
        await page.getByRole('heading', { name: 'Family photography', exact: true }).waitFor();
        await page.getByText('Connecticut', { exact: true }).first().waitFor();
        await page.getByRole('link', { name: 'Contact', exact: true }).first().click();
        stage('local family availability inquiry');
      } else assert((await page.goto(webOrigin + '/contact'))?.status() === 200);
      await page.locator('#firstName').fill('Rehearsal');
      await page.locator('#lastName').fill('Example');
      await page.locator('#email').fill(expectedEmail);
      await page.locator('#contactMethod').selectOption('email');
      const family = page
        .locator('#sessionTypeId option')
        .filter({ hasText: /family/i })
        .first();
      const value = await family.getAttribute('value');
      assert(value);
      await page.locator('#sessionTypeId').selectOption(value);
      if (localFamilyJourney && !retry) {
        await page.locator('#numberOfPeople').fill('4');
        await page.locator('#childrenDetails').fill('Two children aged four and seven.');
        await page.locator('#shootLocation').selectOption('Outdoors');
        await page
          .locator('#message')
          .fill('Are you available for a weekend family session in Connecticut?');
      }
      const endpoint = apiOrigin + '/inquiries';
      const button = page.getByRole('button', { name: 'Send inquiry', exact: true });
      async function press() {
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url() === endpoint && r.request().method() === 'POST'),
          button.click(),
        ]);
        return response;
      }
      const start = Date.now();
      if (retry) {
        stage('deliberate synthetic verification rejection');
        // Corrupt just this diagnostic challenge. Never replace a response
        // or retry an uncertain outcome.
        await page.route(
          endpoint,
          (route) => {
            const fields = route.request().postDataJSON();
            return route.continue({
              postData: JSON.stringify({ ...fields, turnstileToken: 'invalid-test-challenge' }),
            });
          },
          { times: 1 },
        );
        const rejected = await press();
        assert(
          rejected.status() === 400 && (await rejected.json()).error?.code === 'captcha_invalid',
        );
        await page.getByText('Complete the verification again.', { exact: true }).first().waitFor();
        assert(receipts === 1 && submissions === 2);
      }
      stage(
        retry
          ? 'immediate retry and synthetic receipt'
          : 'first-press acceptance and synthetic receipt',
      );
      const sent = await press();
      if (sent.status() === 429) stage('inquiry rate limit. Wait for the next ten-minute window');
      assert(sent.status() === 202 && (await sent.json()).status === 'sent');
      await page.getByRole('heading', { name: 'Thank you for getting in touch.' }).waitFor();
      assert(submissions === (retry ? 3 : 1) && receipts === (retry ? 2 : 1));
      if (retry) assert(Date.now() - start < 60000);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    for (const server of servers) {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
  }
}
