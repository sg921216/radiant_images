import { z } from '../packages/shared/src/validation';
import {
  codeVerificationInputSchema,
  forgetBrowserInputSchema,
  ownerSessionShareSchema,
  sessionViewSchema,
} from '../packages/shared/src/schemas/sessionShare';
import { idSchema } from '../packages/shared/src/schemas/common';

const noMail = z.object({
  ownerActivity: z.literal(true),
  issued: z.literal(0),
  sent: z.literal(0),
});
const neutral = z.literal('not_available');
const retiredInput = codeVerificationInputSchema.extend({
  rememberedAccess: forgetBrowserInputSchema.shape.rememberedAccess,
});
export const sharingProof = z.discriminatedUnion('sharingMode', [
  noMail.extend({
    sharingMode: z.literal('off'),
    owner: z.literal('session_sharing_off'),
    clients: z.array(neutral).length(4),
  }),
  noMail.extend({
    sharingMode: z.literal('on'),
    shared: z.literal(true),
    view: z.literal('verification_required'),
    revoked: neutral,
    retired: z.strictObject({ link: neutral, code: neutral, grant: neutral }).optional(),
  }),
]);

type Probe = {
  clientId: string;
  webOrigin: string;
  mode: 'off' | 'on';
  retired?: z.infer<typeof retiredInput>;
  send: (path: string, method: string, data?: object) => Promise<Response>;
  measure: () => Promise<{ lastSeen: string | null; issued: number | null; sent: number }>;
};

// The tester gateway supplies a dedicated synthetic client and a normal owner
// session. Keep the address, revision, private URL and proofs in memory only.
export async function probeSharing({ clientId, webOrigin, mode, send, measure, retired }: Probe) {
  const fail = () => {
    throw Error('Private sharing check failed');
  };
  const path = '/admin/clients/' + idSchema.parse(clientId) + '/session-share';
  const read = async (response: Response) => {
    if (response.status !== 200) return fail();
    const parsed = ownerSessionShareSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : fail();
  };
  const refusal = async (response: Response, status: number, code: string) => {
    const expected = z.strictObject({
      error: z.strictObject({ code: z.literal(code), message: z.string() }),
    });
    if (response.status !== status || !expected.safeParse(await response.json()).success) fail();
    return code;
  };
  const client = (action: string, body: object) => send('/client-session/' + action, 'POST', body);
  const before = await measure();
  let retirement;
  if (retired !== undefined) {
    const parsed = retiredInput.safeParse(retired);
    if (!parsed.success || mode !== 'on') return fail();
    const { token, code, rememberedAccess } = parsed.data;
    retirement = {
      link: await refusal(await client('view', { token }), 404, 'not_available'),
      code: await refusal(await client('verify', { token, code }), 404, 'not_available'),
      grant: await refusal(await client('view', { token, rememberedAccess }), 404, 'not_available'),
    };
  }
  const current = await read(await send(path, 'GET'));
  if (current.linkState !== 'private' || current.sharingEnabled !== (mode === 'on')) fail();
  const share = () =>
    send(path, 'PUT', {
      shared: true,
      addressConfirmed: true,
      confirmedAddress: current.verificationAddress,
      expectedRevision: current.sharingRevision,
      reviewedOtherClientCount: current.otherClientCount,
    });
  let outcome;
  if (mode === 'off') {
    const owner = await refusal(await share(), 409, 'session_sharing_off');
    const clients = [];
    const token = '0'.repeat(64);
    for (const [action, body] of [
      ['view', { token }],
      ['request-code', { token }],
      ['verify', { token, code: 'ABCDEFGH' }],
      ['forget', { token, rememberedAccess: 'x'.repeat(43) }],
    ] as const)
      clients.push(await refusal(await client(action, body), 404, 'not_available'));
    outcome = { owner, clients };
  } else {
    let shared: z.infer<typeof ownerSessionShareSchema> | undefined;
    let token: string;
    let refused = false;
    try {
      const response = await share();
      refused = response.status >= 400 && response.status < 500;
      shared = await read(response);
      const link = URL.parse(shared.shareUrl ?? '');
      if (!link || link.origin !== webOrigin) return fail();
      token = link.pathname.slice(3);
      const view = await client('view', { token });
      const parsed = sessionViewSchema.safeParse(await view.json());
      if (view.status !== 200 || !parsed.success || parsed.data.status !== 'verification_required')
        fail();
    } finally {
      // A lost or malformed reply may follow a committed PUT. Read the
      // dedicated fixture again, never retry the share or override a 409.
      if (!refused) {
        const active = shared ?? (await read(await send(path, 'GET')));
        if (active.linkState !== 'private') {
          if (
            active.linkState !== 'shared' ||
            active.verificationAddress !== current.verificationAddress
          )
            fail();
          const revoked = await read(
            await send(path, 'PUT', { shared: false, expectedRevision: active.sharingRevision }),
          );
          if (revoked.linkState !== 'private') fail();
        }
      }
    }
    const revoked = await refusal(await client('view', { token }), 404, 'not_available');
    outcome = { shared: true, view: 'verification_required', revoked };
  }
  const after = await measure();
  if (
    !before.lastSeen ||
    !after.lastSeen ||
    !(Date.parse(after.lastSeen) > Date.parse(before.lastSeen)) ||
    !Number.isSafeInteger(before.issued) ||
    before.issued === null ||
    before.issued < 0 ||
    !Number.isSafeInteger(before.sent) ||
    before.sent < 0 ||
    after.issued !== before.issued ||
    after.sent !== before.sent
  )
    fail();
  return sharingProof.parse({
    ...outcome,
    ...(retirement && { retired: retirement }),
    sharingMode: mode,
    ownerActivity: true,
    issued: 0,
    sent: 0,
  });
}

// Use only a real, already authenticated owner session and a non-deliverable
// fixture. No release credential or session is sent to anonymous routes.
export async function probeGateway(input: {
  session: string;
  clientId: string;
  webOrigin: string;
  apiOrigin: string;
  mode: 'on' | 'off';
  db: D1Database;
  fetch(request: Request): Promise<Response>;
}) {
  const { db, session, mode, webOrigin, apiOrigin } = input;
  const clientId = idSchema.parse(input.clientId);
  if (!/^[a-zA-Z0-9_-]{43}$/.test(session)) throw Error('Invalid probe session');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session));
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  return probeSharing({
    clientId,
    webOrigin,
    mode,
    async measure() {
      const row = await db
        .prepare(
          `SELECT
        (SELECT last_seen_at FROM sessions WHERE token_hash=?1) AS lastSeen,
        (SELECT count(*) FROM client_session_codes) AS issued,
        (SELECT count(*) FROM verification_history_receipts) +
        (SELECT count(*) FROM client_emails WHERE subject='Session verification') AS sent
        FROM clients c LEFT JOIN client_session_details d ON d.client_id=c.id
        WHERE c.id=?2 AND lower(c.email) LIKE '%.invalid'
          AND lower(coalesce(d.recipient_email,c.email)) LIKE '%.invalid'`,
        )
        .bind(hash, clientId)
        .first<{ lastSeen: string | null; issued: number; sent: number }>();
      if (!row?.lastSeen) throw Error('Missing owner session or synthetic probe record');
      return row;
    },
    async send(path, method, data) {
      if (
        data &&
        'confirmedAddress' in data &&
        !String(data.confirmedAddress).toLowerCase().endsWith('.invalid')
      )
        throw Error('Probe fixture changed');
      const admin = path.startsWith('/admin/');
      return input.fetch(
        new Request(apiOrigin + path, {
          method,
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
          headers: {
            'Content-Type': 'application/json',
            Origin: webOrigin,
            ...(admin && { Authorization: 'Bearer ' + session }),
          },
          ...(data && { body: JSON.stringify(data) }),
        }),
      );
    },
  });
}
