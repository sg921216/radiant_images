import type {
  Reporter,
  TestCase,
  TestResult,
  TestError,
  TestStep,
} from '@playwright/test/reporter';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { retainStepTrace } from './private-step-trace';
import { sanitizeAttachmentText, sanitizeTestOutput } from './sanitize-test-output';
function scrub(value: unknown, seen = new WeakSet<object>()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const key of Object.keys(value)) {
    const object = value as Record<string, unknown>;
    const item = object[key];
    if (typeof item === 'string') object[key] = sanitizeTestOutput(item);
    else if (!Buffer.isBuffer(item)) scrub(item, seen);
  }
}
// The HTML reporter reopens source files using either location or stack.
// The test and step locations already identify the failed assertion.
function omitSourceContext(error: TestError) {
  delete error.location;
  delete error.stack;
  delete error.snippet;
  if (error.cause) omitSourceContext(error.cause);
}
export default class PrivateTestReporter implements Reporter {
  onStepBegin(_test: TestCase, _result: TestResult, step: TestStep) {
    // Playwright includes filled values and navigation URLs in its API step titles.
    step.title = step.category === 'pw:api' ? 'Browser action' : sanitizeTestOutput(step.title);
  }
  onStepEnd(_test: TestCase, _result: TestResult, step: TestStep) {
    scrub(step);
  }
  onError(error: TestError) {
    scrub(error);
    omitSourceContext(error);
  }
  onTestEnd(test: TestCase, result: TestResult) {
    retainStepTrace(result, test.location.file);
    scrub(result);
    result.errors.forEach(omitSourceContext);
    for (const attachment of result.attachments) {
      if (attachment.body && /text|json/.test(attachment.contentType))
        attachment.body = Buffer.from(sanitizeAttachmentText(attachment.body.toString('utf-8')));
      if (attachment.path && /\.(md|txt|json)$/.test(attachment.path)) {
        const root = resolve(test.parent.project()?.outputDir ?? 'test-results'),
          file = resolve(attachment.path),
          within = relative(root, file);
        if (!within.startsWith('..') && !isAbsolute(within)) {
          const text = readFileSync(file, 'utf-8');
          writeFileSync(file, sanitizeAttachmentText(text), 'utf-8');
        }
      }
    }
  }
}
