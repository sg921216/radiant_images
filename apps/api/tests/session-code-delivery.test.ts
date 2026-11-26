import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { maintain } from '../src/scheduled';
import type { EmailOutcome } from '../src/services/email';
import { clientSessionFixture, minute, start } from './helpers/client-session';

type History = {
  id: string;
  subject: string;
  body: string;
  sentAt: string;
  templateId: string | null;
  questionnaireInviteId: string | null;
};
const historyCount = (id: string) =>
  env.DB.prepare('SELECT count(*) AS n FROM client_emails WHERE client_id=?')
    .bind(id)
    .first<number>('n');

// A new maintenance invocation gets only persisted bindings and the fixture clocks.
function restartMaintenance(elapsed = 0) {
  return maintain(env, {
    now: () => new Date('2026-11-13T12:00:00Z'),
    proofTime: async () => new Date(start + elapsed),
    fetch: async () => {
      throw new Error('Unexpected external request during recovery');
    },
    deliverEmail: async () => {
      throw new Error('Recovery must not dispatch mail');
    },
  });
}

test('confirmed delivery uses the reviewed recipient and verification activity stays out of the owner records', async () => {
  const providerId = crypto.randomUUID();
  const f = await clientSessionFixture(async () => ({ kind: 'accepted', providerId }));
  const address = 'reviewed@example.invalid';
  const { id, token, email } = await f.open('ordinary@example.invalid', 'Studio summary', address);
  const list = async () => {
    const r = await f.owner.request('/admin/clients');
    expect(r.status).toBe(200);
    return r.json();
  };
  const detail = async () => {
    const r = await f.owner.request(f.owner.path(id));
    expect(r.status).toBe(200);
    return r.json<{ emails: History[] }>();
  };
  const before = await list();
  expect((await detail()).emails.length).toBe(0);
  const code = await f.issue(token);
  expect(f.mail[0]?.to === address && !f.mail[0].body.includes('/s/')).toBe(true);
  const accepted = await detail();
  expect(accepted.emails.length).toBe(1);
  const row = accepted.emails[0]!;
  expect(
    row.subject === 'Session verification' &&
      row.body === '[access code omitted]' &&
      row.templateId === null &&
      row.questionnaireInviteId === null,
  ).toBe(true);
  const firstList = await list();
  expect(JSON.stringify(firstList) === JSON.stringify(before)).toBe(true);
  const grant = await f.redeem(token, code);
  const later = await detail();
  expect(
    JSON.stringify(later) === JSON.stringify(accepted) &&
      JSON.stringify(await list()) === JSON.stringify(before),
  ).toBe(true);
  const exposed = JSON.stringify([firstList, later]);
  for (const value of [
    token,
    code,
    grant.rememberedAccess,
    providerId,
    'issuanceId',
    'usedAt',
    'grantCount',
  ])
    expect(exposed.includes(value)).toBe(false);
  const ordinary = await f.owner.request(f.owner.path(id) + '/emails', 'POST', {
    subject: 'Ordinary fixture',
    body: 'Studio follow-up.',
  });
  expect(ordinary.status).toBe(201);
  expect(f.mail.length === 2 && f.mail[1]?.to === email).toBe(true);
});

test.each(['not_sent', 'unknown'] as const)(
  'a %s delivery has no accepted history and no automatic resend',
  async (kind) => {
    const f = await clientSessionFixture(async () => ({ kind }));
    const { id, token } = await f.open();
    const response = await f.call('request-code', { token });
    expect(response.status).toBe(kind === 'not_sent' ? 502 : 504);
    await restartMaintenance();
    expect(await historyCount(id)).toBe(0);
    expect(f.mail.length).toBe(1);
    if (kind === 'unknown') await f.redeem(token, f.lastCode());
    else expect((await f.proof(id)) === null).toBe(true);
  },
);

type Receipt = {
  issuance_id: string;
  client_id: string;
  reserved_at: string;
  gmail_message_id: string;
  accepted_at: string;
};
async function acceptedReceipt(id: string) {
  const row = await env.DB.prepare(
    'SELECT * FROM verification_history_receipts WHERE client_id=? AND accepted_at IS NOT NULL',
  )
    .bind(id)
    .first<Receipt>();
  expect(row !== null).toBe(true);
  return row!;
}
async function replayReceipt(row: Receipt) {
  await env.DB.prepare(
    'INSERT OR IGNORE INTO verification_history_receipts(issuance_id,client_id,reserved_at,gmail_message_id,accepted_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=?)',
  )
    .bind(
      row.issuance_id,
      row.client_id,
      row.reserved_at,
      row.gmail_message_id,
      row.accepted_at,
      row.client_id,
    )
    .run();
  await restartMaintenance();
}
const holdHistory = () =>
  env.DB.exec(
    "CREATE TRIGGER hold_verification_history BEFORE INSERT ON client_emails WHEN NEW.subject='Session verification' BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;",
  );

test.each(['before receipt', 'after receipt'] as const)(
  'restart %s relies on durable acceptance and never sends again',
  async (point) => {
    const f = await clientSessionFixture();
    const { id, token } = await f.open();
    if (point === 'before receipt') {
      for (const event of ['INSERT', 'UPDATE'])
        await env.DB.exec(
          'CREATE TRIGGER hold_receipt_' +
            event +
            ' BEFORE ' +
            event +
            " ON verification_history_receipts WHEN NEW.accepted_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;",
        );
    } else await holdHistory();
    const reply = await f.call('request-code', { token });
    expect(f.mail.length).toBe(1);
    expect(reply.status).toBe(point === 'before receipt' ? 504 : 202);
    expect(await historyCount(id)).toBe(0);
    let receipt: Receipt | undefined;
    if (point === 'after receipt') {
      receipt = await acceptedReceipt(id);
      await env.DB.exec('DROP TRIGGER hold_verification_history');
    } else {
      expect(
        await env.DB.prepare(
          'SELECT count(*) AS n FROM verification_history_receipts WHERE accepted_at IS NOT NULL',
        ).first('n'),
      ).toBe(0);
      for (const event of ['INSERT', 'UPDATE'])
        await env.DB.exec('DROP TRIGGER hold_receipt_' + event);
    }
    await restartMaintenance();
    if (receipt) {
      await replayReceipt(receipt);
      await replayReceipt(receipt);
      const row = await env.DB.prepare(
        'SELECT id,body,sent_at FROM client_emails WHERE client_id=?',
      )
        .bind(id)
        .first<{ id: string; body: string; sent_at: string }>();
      expect(
        row?.id === receipt.issuance_id &&
          row.sent_at === receipt.accepted_at &&
          row.body === '[access code omitted]',
      ).toBe(true);
    }
    expect(await historyCount(id)).toBe(receipt ? 1 : 0);
    f.advanceTo(15 * minute);
    expect((await f.call('verify', { token, code: f.lastCode() })).status).toBe(400);
    expect(f.mail.length).toBe(1);
  },
);

test.each(['accepted', 'not_sent', 'unknown'] as const)(
  'a delayed %s result preserves a superseding issuance',
  async (kind) => {
    let entered!: () => void, release!: (outcome: EmailOutcome) => void;
    const waiting = new Promise<void>((r) => {
      entered = r;
    });
    const firstReply = new Promise<EmailOutcome>((r) => {
      release = r;
    });
    let sends = 0;
    const f = await clientSessionFixture(async () => {
      if (++sends === 1) {
        entered();
        return firstReply;
      }
      return { kind: 'accepted', providerId: crypto.randomUUID() };
    });
    const { id, token } = await f.open();
    await holdHistory();
    const first = f.call('request-code', { token });
    let newest: string;
    try {
      expect(await Promise.race([waiting.then(() => true), first.then(() => false)])).toBe(true);
      f.advanceTo(minute);
      newest = await f.issue(token);
    } finally {
      release(kind === 'accepted' ? { kind, providerId: crypto.randomUUID() } : { kind });
    }
    expect((await first).status).toBe(kind === 'accepted' ? 202 : kind === 'not_sent' ? 502 : 504);
    const receipts = (
      await env.DB.prepare(
        'SELECT * FROM verification_history_receipts WHERE client_id=? AND accepted_at IS NOT NULL',
      )
        .bind(id)
        .all<Receipt>()
    ).results;
    expect(receipts.length).toBe(kind === 'accepted' ? 2 : 1);
    await env.DB.exec('DROP TRIGGER hold_verification_history');
    await restartMaintenance();
    for (const receipt of receipts) {
      await replayReceipt(receipt);
      await replayReceipt(receipt);
      const stamp = await env.DB.prepare('SELECT sent_at FROM client_emails WHERE id=?')
        .bind(receipt.issuance_id)
        .first('sent_at');
      expect(stamp === receipt.accepted_at).toBe(true);
    }
    expect(await historyCount(id)).toBe(receipts.length);
    await f.redeem(token, newest);
    expect(sends).toBe(2);
  },
);

test('deletion before history repair removes the receipt and its history', async () => {
  const f = await clientSessionFixture();
  const { id, token } = await f.open();
  await holdHistory();
  await f.issue(token);
  const receipt = await acceptedReceipt(id);
  expect((await f.owner.request(f.owner.path(id), 'DELETE')).status).toBe(204);
  await env.DB.exec('DROP TRIGGER hold_verification_history');
  await restartMaintenance();
  expect(
    await env.DB.prepare(
      'SELECT count(*) AS n FROM verification_history_receipts WHERE issuance_id=?',
    )
      .bind(receipt.issuance_id)
      .first('n'),
  ).toBe(0);
  expect(await historyCount(id)).toBe(0);
  expect(f.mail.length).toBe(1);
});

test('late positive evidence for an uncertain issuance repairs its original history exactly once', async () => {
  const f = await clientSessionFixture(async () => ({ kind: 'unknown' }));
  const { id, token } = await f.open();
  expect((await f.call('request-code', { token })).status).toBe(504);
  const original = await env.DB.prepare(
    'SELECT c.issuance_id, c.requested_at FROM client_session_codes c JOIN client_session_links l ON l.id=c.link_id WHERE l.client_id=?',
  )
    .bind(id)
    .first<{ issuance_id: string; requested_at: string }>();
  expect(original !== null).toBe(true);
  expect(await historyCount(id)).toBe(0);
  f.advanceTo(minute);
  expect((await f.call('request-code', { token })).status).toBe(504);
  const evidence = {
    issuance_id: original!.issuance_id,
    client_id: id,
    reserved_at: original!.requested_at,
    gmail_message_id: crypto.randomUUID(),
    accepted_at: new Date(Date.parse(original!.requested_at) + 10).toISOString(),
  };
  // A provider receipt is independent positive evidence for this specific issuance.
  await env.DB.prepare(
    'UPDATE verification_history_receipts SET gmail_message_id=?,accepted_at=? WHERE issuance_id=? AND client_id=?',
  )
    .bind(evidence.gmail_message_id, evidence.accepted_at, evidence.issuance_id, id)
    .run();
  await replayReceipt(evidence);
  await replayReceipt(evidence);
  expect(await historyCount(id)).toBe(1);
  expect(
    (await env.DB.prepare('SELECT sent_at FROM client_emails WHERE id=?')
      .bind(evidence.issuance_id)
      .first('sent_at')) === evidence.accepted_at,
  ).toBe(true);
  expect(f.mail.length).toBe(2);
});
