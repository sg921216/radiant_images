import PostalMime, { addressParser } from 'postal-mime';
import { trialExample, trialLabels, type TrialLabel } from './inquiry-cases';

export type Profiles = { sender: string; destination: string };
export type Comparison = {
  caseId: string;
  receivedAt: string;
  senderMatches: boolean;
  mailboxMatches: boolean;
  replyMatches: boolean;
  subjectMatches: boolean;
  bodyMatches: boolean;
  fieldIssues?: TrialLabel[] | undefined;
};
export type Start = { id: string; submitted: string | null };

async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Use the final receiving system's timestamp. The sender's Date and earlier
// relay timestamps cannot establish arrival at the assigned mailbox.
function mailboxTime(hop: string) {
  const separator = hop.indexOf(';');
  if (separator < 0) return null;
  const delivery = hop.slice(0, separator).trim();
  // Yahoo can name its mailbox either directly or in the pod-id of its
  // internal delivery service. A cluster hostname alone is insufficient.
  const direct = /^(?:from\s+\S+\s+)?by\s+(?:[a-z0-9-]+\.)+yahoo\.com\s+.+$/i;
  const internal =
    /^(?:from\s+\S+\s+)?by\s+[a-z0-9-]+\.[a-z0-9-]+\.svc\.cluster\.local\s+pod-id\s+(?:[a-z0-9-]+\.)+yahoo\.com\s+with\s+https?$/i;
  if (!direct.test(delivery) && !internal.test(delivery)) return null;
  const match = hop
    .slice(separator + 1)
    .match(
      /^\s*(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d\d):(\d\d):(\d\d)\s+([+-])(\d\d)(\d\d)(?:\s+\([A-Z]+\))?\s*$/i,
    );
  if (!match) return null;
  const [, day, month, year, hour, minute, second, sign, zoneHours, zoneMinutes] = match;
  const index = 'jan feb mar apr may jun jul aug sep oct nov dec'
    .split(' ')
    .indexOf(month!.toLowerCase());
  const date = new Date(
    Date.UTC(Number(year), index, Number(day), Number(hour), Number(minute), Number(second)),
  );
  if (
    index < 0 ||
    date.getUTCMonth() !== index ||
    date.getUTCHours() !== Number(hour) ||
    date.getUTCMinutes() !== Number(minute) ||
    date.getUTCSeconds() !== Number(second) ||
    Number(zoneHours) > 14 ||
    Number(zoneMinutes) > 59
  )
    return null;
  const offset = (Number(zoneHours) * 60 + Number(zoneMinutes)) * (sign === '+' ? 1 : -1);
  return new Date(date.getTime() - offset * 60000).toISOString();
}

// This run uses the verified primary account as its From address. No email
// address, raw source, attachment, subject or free text leaves the parser.
export async function compareOriginal(
  source: string,
  profiles: Profiles,
): Promise<Comparison | null> {
  if (!source || source.length > 262144) return null;
  try {
    const mail = await PostalMime.parse(source.replace(/^\uFEFF/, ''), {
      maxNestingDepth: 4,
      forceRfc822Attachments: true,
    });
    const headers = (key: string) => mail.headers.filter((h) => h.key === key);
    const oneAddress = (key: string) => {
      const list = headers(key);
      if (list.length !== 1) return '';
      const addresses = addressParser(list[0]!.value);
      return addresses.length === 1 ? (addresses[0]?.address?.trim().toLowerCase() ?? '') : '';
    };
    const receivedAt = mailboxTime(headers('received')[0]?.value ?? '');
    const body = mail.text?.replace(/\r\n?/g, '\n').replace(/\n+$/, '') ?? '';
    const ids = [...body.matchAll(/^First name: (t071-\d{8}-\d{2})$/gm)];
    if (!receivedAt || ids.length !== 1) return null;
    const caseId = ids[0]![1]!;
    const from = oneAddress('from'),
      to = oneAddress('to');
    const { session, lines } = trialExample(caseId);
    const expected = lines.join('\n');
    // Compare the whole message as well as named fields. An extra line or a
    // reordered field must fail even when its label and value are recognizable.
    const actual = body.split(/\n(?=[^:\n]+: )/);
    const fieldIssues =
      body === expected
        ? []
        : trialLabels.filter((label) => {
            const prefix = label + ': ';
            const found = actual.filter((line) => line.startsWith(prefix));
            return found.length > 1 || found[0] !== lines.find((line) => line.startsWith(prefix));
          });
    return {
      caseId,
      receivedAt,
      senderMatches: !!from && (await digest(JSON.stringify([from, from]))) === profiles.sender,
      mailboxMatches:
        !!to &&
        (await digest(to)) === profiles.destination &&
        !headers('cc').length &&
        !headers('bcc').length,
      replyMatches: oneAddress('reply-to') === 'trial@example.invalid',
      subjectMatches:
        headers('subject').length === 1 &&
        mail.subject === 'New ' + session + ' photography inquiry',
      ...(fieldIssues.length ? { fieldIssues } : {}),
      bodyMatches:
        body === expected &&
        headers('content-type').length === 1 &&
        /^text\/plain(?:\s*;|$)/i.test(headers('content-type')[0]!.value) &&
        mail.attachments.length === 0 &&
        mail.html === undefined,
    };
  } catch {
    return null;
  }
}

export function reviewCases(cases: Start[], checks: (Comparison | null)[], now: number) {
  const rows = cases.map(({ id, submitted }) => {
    const found = checks.filter((c) => c?.caseId === id);
    const match = found.length === 1 ? found[0] : null;
    const elapsedMs =
      match && submitted ? Date.parse(match.receivedAt) - Date.parse(submitted) : null;
    const issues: string[] = [];
    if (!submitted) issues.push('Awaiting submission');
    if (!match) issues.push(found.length ? 'Duplicate message' : 'Awaiting original');
    else {
      if (!match.senderMatches) issues.push('From');
      if (!match.mailboxMatches) issues.push('To');
      if (!match.replyMatches) issues.push('Reply-To');
      if (!match.subjectMatches) issues.push('Subject');
      if (match.fieldIssues?.length) issues.push(...match.fieldIssues);
      else if (!match.bodyMatches) issues.push('Body');
      if (
        elapsedMs !== null &&
        (!Number.isFinite(elapsedMs) ||
          elapsedMs < 0 ||
          elapsedMs > 300000 ||
          Date.parse(match.receivedAt) > now)
      )
        issues.push('Arrival outside window');
    }
    return { caseId: id, submitted, receivedAt: match?.receivedAt ?? null, elapsedMs, issues };
  });
  const invalid = checks.filter((c) => !c || !cases.some((row) => row.id === c.caseId)).length;
  return {
    rows,
    invalid,
    ready:
      cases.length > 0 &&
      new Set(cases.map((c) => c.id)).size === cases.length &&
      !invalid &&
      rows.every((r) => !r.issues.length),
  };
}
