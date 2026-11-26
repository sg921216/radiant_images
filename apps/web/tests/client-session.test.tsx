import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import routes from '../app/routes';

const modules = import.meta.glob<{ default: ComponentType }>('../app/routes/public/s.*.tsx');
const a = 'a'.repeat(64),
  b = 'b'.repeat(64),
  grantA = 'A'.repeat(43),
  grantB = 'B'.repeat(43);
const firstMessage = 'First studio paragraph.\n\nhttps://example.invalid/studio';
const serviceStart = Date.parse('2027-01-02T09:00:00Z'),
  day = 86400_000;
type Reply = (op: string, body: Record<string, string>) => Response | Promise<Response>;
function verified(token: string, now = serviceStart, deadline = serviceStart + 30 * day) {
  return {
    status: 'verified',
    summary: {
      firstName: token === a ? 'StudioOne' : 'StudioTwo',
      sessionType: 'Family',
      sessionDate: null,
      message: firstMessage,
    },
    serverNow: new Date(now).toISOString(),
    expiresAt: new Date(deadline).toISOString(),
  };
}
const required = () => Response.json({ status: 'verification_required' });
const unavailable = () =>
  Response.json(
    { error: { code: 'not_available', message: 'This page is not available.' } },
    { status: 404 },
  );
function controlled<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function fixture(offset = 0) {
  const entry = routes.find((row) => 'path' in row && row.path === 's/:token');
  const load = entry && modules['../app/' + entry.file];
  if (!load)
    throw new Error('The private session page must be registered before exercising its controls');
  const Page = (await load()).default;
  // jsdom supplies storage but does not implement the browser's named lock queue.
  const queues = new Map<string, Promise<unknown>>();
  const locks = {
    request(name: string, ...args: unknown[]) {
      const callback = args.at(-1) as (lock: { name: string }) => unknown;
      const task = (queues.get(name) ?? Promise.resolve()).then(() => callback({ name }));
      queues.set(
        name,
        task.catch(() => {}),
      );
      return task;
    },
  };
  vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: locks } }));
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  let wall = serviceStart + offset,
    monotonic = 0,
    origin = wall,
    now = serviceStart;
  vi.setSystemTime(wall);
  vi.spyOn(Date, 'now').mockImplementation(() => wall);
  const performanceImpl = performance;
  vi.stubGlobal(
    'performance',
    new Proxy(performanceImpl, {
      get(target, key) {
        if (key === 'now') return () => monotonic;
        if (key === 'timeOrigin') return origin;
        const member = Reflect.get(target, key, target);
        return typeof member === 'function' ? member.bind(target) : member;
      },
    }),
  );
  const calls: { op: string; body: Record<string, string> }[] = [];
  let initialView: (() => void) | undefined;
  let respond: Reply = (op, body) => {
    const data = verified(body.token!, now);
    const grant = body.token === a ? grantA : grantB;
    if (op === 'verify') return Response.json({ ...data, rememberedAccess: grant });
    if (op === 'request-code') return Response.json({ status: 'code_requested' }, { status: 202 });
    if (op === 'forget') return new Response(null, { status: 204 });
    return body.rememberedAccess === grant ? Response.json(data) : required();
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const op = new URL(String(input)).pathname.split('/').at(-1)!;
    const body = JSON.parse(String(init?.body));
    calls.push({ op, body });
    if (op === 'view') {
      initialView?.();
      initialView = undefined;
    }
    return respond(op, body);
  });
  async function mount(token = a) {
    const started = new Promise<void>((resolve) => {
      initialView = resolve;
    });
    const view = render(
      <MemoryRouter initialEntries={['/s/' + token]}>
        <Routes>
          <Route path="s/:token" element={<Page />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => {
      await started;
    });
    return view;
  }
  async function tick(ms: number, wallStep = ms, monoStep = ms) {
    wall += wallStep;
    monotonic += monoStep;
    now += ms;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }
  return {
    mount,
    tick,
    calls,
    reply: (handler: Reply) => {
      respond = handler;
    },
    changeOrigin: () => {
      origin += day;
    },
    setMono: (value: number) => {
      monotonic = value;
    },
    setService: (at: number) => {
      now = at;
    },
  };
}
const present = (text: string) => document.body.textContent?.includes(text) ?? false;
function button(name: RegExp) {
  const node = screen.queryByRole('button', { name });
  if (!node) throw new Error('Expected an accessible session action');
  return node as HTMLButtonElement;
}
async function click(name: RegExp) {
  await act(async () => {
    fireEvent.click(button(name));
  });
}
function codeField() {
  const field = screen.queryByRole('textbox', { name: /code/i });
  if (!field) throw new Error('Expected a single accessible code field');
  return field as HTMLInputElement;
}
const ask = /request.*code|send.*code|email.*code/i,
  verify = /^verify|confirm code/i,
  forget = /forget this browser/i;
async function enterCode() {
  const field = codeField();
  expect(field.autocomplete).toBe('one-time-code');
  const code = ['abcd', 'efgh'].join('-');
  await act(async () => {
    const pasted = fireEvent.paste(field, { clipboardData: { getData: () => code } });
    if (pasted) fireEvent.input(field, { target: { value: code }, inputType: 'insertFromPaste' });
  });
  await click(verify);
}
async function verifyFresh() {
  await click(ask);
  await enterCode();
}
const hasGrant = (grant: string) =>
  Object.values(localStorage).some((value) => typeof value === 'string' && value.includes(grant));

test('request is explicit, the newest code can be pasted and the summary preserves plain text', async () => {
  const f = await fixture();
  await f.mount();
  expect(f.calls.map((c) => c.op)).toEqual(['view']);
  await click(ask);
  expect(present('newest') || present('latest') || present('most recent')).toBe(true);
  expect(screen.queryAllByRole('textbox', { name: /code/i }).length).toBe(1);
  await enterCode();
  expect(present('StudioOne') && present('First studio paragraph.')).toBe(true);
  expect(screen.queryByRole('link', { name: /example\.invalid/ }) === null).toBe(true);
  const message = Array.from(document.querySelectorAll('p,dd,pre,div')).find(
    (element) => element.textContent === firstMessage,
  );
  const blocks = screen.queryByText('First studio paragraph.')?.parentElement;
  expect(
    Boolean(
      message &&
      ['pre', 'pre-wrap', 'pre-line', 'break-spaces'].includes(
        getComputedStyle(message).whiteSpace,
      ),
    ) ||
      Boolean(message?.querySelector('br + br')) ||
      Boolean(blocks?.querySelector('p + p')),
  ).toBe(true);
  expect(screen.queryByText(/session date/i) === null).toBe(true);
  const saved = Object.values(localStorage).join(' ');
  expect(!saved.includes('StudioOne') && !saved.includes(firstMessage)).toBe(true);
});
test('a reload omits an empty message and clears all old fields during a refused fresh read', async () => {
  const f = await fixture();
  const view = await f.mount();
  await verifyFresh();
  view.unmount();
  const data = verified(a);
  data.summary.message = '';
  f.reply(() => Response.json(data));
  await f.mount();
  expect(present('StudioOne')).toBe(true);
  expect(screen.queryByText(/^message|message from/i) === null).toBe(true);
  const delayed = controlled<Response>();
  f.reply(() => delayed.promise);
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(present('StudioOne')).toBe(false);
  await act(async () => delayed.resolve(new Response(null, { status: 503 })));
  expect(present('StudioOne')).toBe(false);
  expect(Boolean(button(/retry|try again/i))).toBe(true);
});
test('a longer server retry interval leaves the original code available and never sends automatically', async () => {
  const f = await fixture();
  await f.mount();
  f.reply(() =>
    Response.json(
      { error: { code: 'rate_limited', message: 'Wait before trying again.' } },
      { status: 429, headers: { 'Retry-After': '125' } },
    ),
  );
  await click(ask);
  expect(codeField().disabled).toBe(false);
  expect(button(ask).disabled).toBe(true);
  await f.tick(60_000);
  expect(button(ask).disabled).toBe(true);
  await f.tick(65_000);
  expect(button(ask).disabled).toBe(false);
  expect(f.calls.filter((c) => c.op === 'request-code').length).toBe(1);
});
test.each(['suspended', 'unknown', 'offline forget'])(
  'explicit Forget clears this browser on the %s page',
  async (kind) => {
    const f = await fixture();
    const first = await f.mount();
    await verifyFresh();
    first.unmount();
    f.reply((op) => {
      if (op === 'forget' && kind === 'offline forget') throw new TypeError('Offline');
      return unavailable();
    });
    await f.mount(kind === 'unknown' ? b : a);
    await click(forget);
    expect(present('forgotten') || present('cleared') || present('removed')).toBe(true);
    expect(hasGrant(grantA)).toBe(kind === 'unknown');
    expect(present('StudioOne')).toBe(false);
  },
);
test('forgetting one link preserves the other link and its original expiry', async () => {
  const f = await fixture();
  let view = await f.mount(a);
  await verifyFresh();
  view.unmount();
  view = await f.mount(b);
  await verifyFresh();
  view.unmount();
  const prior = Object.values(localStorage).find((v) => v.includes(grantB));
  expect(prior !== undefined).toBe(true);
  view = await f.mount(a);
  await click(forget);
  view.unmount();
  await f.mount(b);
  expect(present('StudioTwo') && !hasGrant(grantA)).toBe(true);
  expect(Object.values(localStorage).includes(prior)).toBe(true);
  expect(f.calls.at(-1)?.body.rememberedAccess === grantB).toBe(true);
});
test.each(['view', 'verify'])(
  'Forget discards a late successful %s and permits fresh explicit verification',
  async (op) => {
    const f = await fixture();
    let view = await f.mount();
    const delayed = controlled<Response>();
    if (op === 'view') {
      await verifyFresh();
      view.unmount();
      f.reply(() => delayed.promise);
      view = await f.mount();
    } else {
      await click(ask);
      f.reply(() => delayed.promise);
      await enterCode();
    }
    f.reply(() => new Response(null, { status: 204 }));
    await click(forget);
    await act(async () =>
      delayed.resolve(
        Response.json({ ...verified(a), ...(op === 'verify' ? { rememberedAccess: grantA } : {}) }),
      ),
    );
    expect(!hasGrant(grantA) && !present('StudioOne')).toBe(true);
    view.unmount();
    f.reply((op) =>
      op === 'view'
        ? required()
        : op === 'request-code'
          ? Response.json({ status: 'code_requested' }, { status: 202 })
          : Response.json({ ...verified(a), rememberedAccess: grantA }),
    );
    await f.mount();
    await verifyFresh();
    expect(present('StudioOne')).toBe(true);
  },
);

test.each([-day, day])(
  'FR-002e device wall offset %i preserves the original service deadline offline',
  async (offset) => {
    const f = await fixture(offset);
    const view = await f.mount();
    await verifyFresh();
    view.unmount();
    const expiry = serviceStart + 30 * day,
      sample = expiry - 5000;
    f.setService(sample);
    f.reply(() => Response.json(verified(a, sample, expiry)));
    await f.mount();
    expect(present('StudioOne')).toBe(true);
    f.reply(() => {
      throw new TypeError('Offline');
    });
    await f.tick(4999);
    expect(present('StudioOne')).toBe(true);
    await f.tick(1);
    expect(present('StudioOne')).toBe(false);
  },
);
test.each(['view', 'verify'] as const)(
  'FR-002e response time is charged before a delayed %s renders',
  async (op) => {
    const f = await fixture();
    const view = await f.mount();
    const reply = controlled<Response>();
    const expiry = serviceStart + 30 * day;
    const sample = op === 'view' ? expiry - 5000 : serviceStart;
    if (op === 'view') {
      await verifyFresh();
      view.unmount();
      f.reply(() => reply.promise);
      await f.mount();
    } else {
      await click(ask);
      f.reply(() => reply.promise);
      await enterCode();
    }
    await f.tick(250, expiry - sample, expiry - sample);
    await act(async () =>
      reply.resolve(
        Response.json({
          ...verified(a, sample, expiry),
          ...(op === 'verify' ? { rememberedAccess: grantA } : {}),
        }),
      ),
    );
    expect(present('StudioOne')).toBe(false);
  },
);
test('FR-002e a delayed view displays only the remaining service time while offline', async () => {
  const f = await fixture();
  const first = await f.mount();
  await verifyFresh();
  first.unmount();
  const expiry = serviceStart + 30 * day;
  const delayed = controlled<Response>();
  f.reply(() => delayed.promise);
  await f.mount();
  await f.tick(2000);
  expect(present('StudioOne')).toBe(false);
  await act(async () => delayed.resolve(Response.json(verified(a, expiry - 5000, expiry))));
  f.reply(() => {
    throw new TypeError('Offline');
  });
  await f.tick(2999);
  expect(present('StudioOne')).toBe(true);
  await f.tick(1);
  expect(present('StudioOne')).toBe(false);
});

test('FR-002e time spent acquiring the grant-storage lock counts against the deadline', async () => {
  const f = await fixture();
  const release = controlled<void>();
  let wait = false;
  let acquisitions = 0;
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, {
      locks: {
        value: {
          request: async (...args: unknown[]) => {
            if (wait) {
              acquisitions++;
              await release.promise;
            }
            return (args.at(-1) as (lock: object) => unknown)({});
          },
        },
      },
    }),
  );
  await f.mount();
  await click(ask);
  const response = controlled<Response>();
  f.reply(() => response.promise);
  await enterCode();
  wait = true;
  try {
    await act(async () =>
      response.resolve(Response.json({ ...verified(a), rememberedAccess: grantA })),
    );
    expect(acquisitions).toBeGreaterThan(0);
    expect(present('StudioOne')).toBe(false);
    await f.tick(250, 30 * day, 30 * day);
  } finally {
    await act(async () => release.resolve());
  }
  expect(present('StudioOne') || hasGrant(grantA)).toBe(false);
});
test.each(['wall rollback', 'monotonic rollback', 'new origin', 'divergence', 'nonfinite'])(
  'FR-002e clears fields after %s and recovers on a fresh read',
  async (kind) => {
    const f = await fixture();
    await f.mount();
    await verifyFresh();
    await f.tick(500);
    if (kind === 'new origin') f.changeOrigin();
    if (kind === 'nonfinite') f.setMono(Number.NaN);
    f.reply(() => {
      throw new TypeError('Offline');
    });
    await f.tick(
      250,
      kind === 'wall rollback' ? -3600_000 : kind === 'divergence' ? 501 : 250,
      kind === 'monotonic rollback' ? -500 : 250,
    );
    expect(present('StudioOne')).toBe(false);
    f.setMono(2000);
    f.reply(() => Response.json(verified(a)));
    await click(/retry|try again/i);
    expect(present('StudioOne')).toBe(true);
  },
);
test.each(['missing', 'invalid', 'expired'] as const)(
  'FR-002e refuses malformed or stale %s service timing',
  async (kind) => {
    const f = await fixture();
    await f.mount();
    await click(ask);
    const result = {
      ...verified(a),
      rememberedAccess: grantA,
      serverNow:
        kind === 'missing'
          ? undefined
          : kind === 'invalid'
            ? 'invalid'
            : new Date(serviceStart + 30 * day).toISOString(),
    };
    f.reply(() => Response.json(result));
    await enterCode();
    expect(present('StudioOne')).toBe(false);
  },
);

test('FR-002e charges the larger clock at exactly 250 ms disagreement', async () => {
  const f = await fixture();
  const first = await f.mount();
  await verifyFresh();
  first.unmount();
  const sample = serviceStart + 30 * day - 5000;
  f.reply(() => Response.json(verified(a, sample, sample + 5000)));
  await f.mount();
  await f.tick(4749, 4999, 4749);
  expect(present('StudioOne')).toBe(true);
  await f.tick(1);
  expect(present('StudioOne')).toBe(false);
});

test('FR-002e a stale display timer cannot clear a newly authorized browser', async () => {
  const f = await fixture();
  const view = await f.mount();
  await verifyFresh();
  view.unmount();
  f.reply(() =>
    Response.json(verified(a, serviceStart + 30 * day - 5000, serviceStart + 30 * day)),
  );
  await f.mount();
  expect(present('StudioOne')).toBe(true);
  await f.tick(2000);
  f.reply(() => new Response(null, { status: 204 }));
  await click(forget);
  f.reply((op) =>
    op === 'view'
      ? required()
      : op === 'request-code'
        ? Response.json({ status: 'code_requested' }, { status: 202 })
        : Response.json({
            ...verified(a, serviceStart + 2000, serviceStart + 2000 + 30 * day),
            rememberedAccess: 'C'.repeat(43),
          }),
  );
  await verifyFresh();
  await f.tick(3000);
  expect(present('StudioOne')).toBe(true);
});
