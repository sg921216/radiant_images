const verificationCode = '[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{4}';
const labeledCode = new RegExp(
  String.raw`(\b(?:code(?:\s*[:=]\s*|\s+is\s+)|(?:verification|access)\s+code\s+)["']?)${verificationCode}\b`,
  'gi',
);
const codeOnly = new RegExp(String.raw`^(\s*)(["']?)${verificationCode}\2(\s*)$`, 'i');

// Preserve the request status and failing step while stripping private values from diagnostics.
export function sanitizeTestOutput(value: string) {
  return value
    .replace(/(\/(?:s|q|questionnaire)\/)[A-Za-z0-9_%~.-]{16,}/gi, '$1[redacted]')
    .replace(/((?:#|[?&])code=)[A-Za-z0-9_%.-]+/gi, '$1[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, '$1[redacted]')
    .replace(
      /("(?:token|questionnaireToken|code|rememberedAccess|grant|email|phone|message|answers|clientMessage|firstName|lastName|sessionType|sessionDate)"\s*:\s*)"(?:[^"\\]|\\.)+"/gi,
      '$1"[redacted]"',
    )
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted]')
    .replace(labeledCode, '$1[redacted]')
    .replace(/\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/g, '[redacted]');
}

export function sanitizeAttachmentText(text: string) {
  // A compact letter-only proof can also be a word in an ordinary assertion.
  // Treat the entire attachment as a field value when it consists solely of a proof.
  return sanitizeTestOutput(text.replace(codeOnly, '$1$2[redacted]$2$3'));
}
