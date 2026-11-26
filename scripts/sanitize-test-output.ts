// Preserve the request status and failing step while stripping private values from diagnostics.
export function sanitizeTestOutput(value: string) {
  return value
    .replace(/(\/(?:s|q|questionnaire)\/)[A-Za-z0-9_%~.-]{16,}/gi, '$1[redacted]')
    .replace(/((?:#|[?&])code=)[A-Za-z0-9_%.-]+/gi, '$1[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, '$1[redacted]')
    .replace(
      /("(?:token|questionnaireToken|code|rememberedAccess|grant|email|phone|message|answers|clientMessage)"\s*:\s*)"(?:[^"\\]|\\.)+"/gi,
      '$1"[redacted]"',
    )
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted]')
    .replace(/\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/g, '[redacted]');
}
