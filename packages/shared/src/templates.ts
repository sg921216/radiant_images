export const PLACEHOLDERS = [
  'firstName',
  'lastName',
  'sessionDate',
  'shootType',
  'questionnaireLink',
] as const;
export const OMITTED_QUESTIONNAIRE_LINK = '[questionnaire link omitted]';
export function validPlaceholders(text: string) {
  let valid = true;
  const rest = text.replace(/\{\{([^{}]+)\}\}/g, (_match, key: string) => {
    if (!(PLACEHOLDERS as readonly string[]).includes(key)) valid = false;
    return '';
  });
  return valid && !rest.includes('{{') && !rest.includes('}}');
}
export function expandTemplate(
  text: string,
  client: Record<string, unknown>,
  link = '{{questionnaireLink}}',
) {
  if (!validPlaceholders(text)) throw new Error('Use only the listed placeholders.');
  const type = String(client.shootType ?? '');
  const values: Record<string, string> = {
    firstName: String(client.firstName ?? ''),
    lastName: String(client.lastName ?? ''),
    sessionDate: client.sessionDate ? String(client.sessionDate) : 'Not scheduled',
    shootType: String(client.sessionTypeName ?? type.charAt(0).toUpperCase() + type.slice(1)),
    questionnaireLink: link,
  };
  return text.replace(/\{\{([^{}]+)\}\}/g, (_match, key: string) => values[key]!);
}
export function hasPrivateAppUrl(text: string, origin: string) {
  const appOrigin = new URL(origin).origin;
  // Normalize relative paths as well as fully qualified links before matching their route.
  let decoded = text;
  for (let level = 0; level < 3; level++) {
    const next = decoded.replace(/%[0-7][0-9a-f]/gi, (byte) =>
      String.fromCharCode(parseInt(byte.slice(1), 16)),
    );
    if (next === decoded) break;
    decoded = next;
  }
  for (const candidate of decoded.match(
    /https?:\/\/[^\s<>"']+|\/\/[^\s<>"']+|\/(?:q|s)\/[^\s<>"']*/gi,
  ) ?? []) {
    try {
      const url = new URL(candidate, origin);
      if (url.origin === appOrigin && /^\/(?:q|s)\//.test(url.pathname)) return true;
    } catch {
      /* Non-URLs remain plain text. */
    }
  }
  return false;
}
// Supported by earlier template clients.
export const hasQuestionnaireUrl = hasPrivateAppUrl;
