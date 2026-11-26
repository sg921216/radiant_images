import type { TestResult, TestStep } from '@playwright/test/reporter';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import ts from 'typescript';
import { privateText } from './privacy-gates';

// Use authored labels for the timeline. Runtime step titles and arguments can
// contain the full contents of a fill, navigation or request.
function staticLabels(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const labels = new Map<string, string>();
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const call = node.expression.getText(source);
      const category =
        call === 'test.step'
          ? 'test.step'
          : call === 'expect' || call === 'expect.soft'
            ? 'expect'
            : null;
      const label = node.arguments[category === 'test.step' ? 0 : 1];
      if (category && label && ts.isStringLiteralLike(label) && !privateText(label.text)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        labels.set(category + ':' + (line + 1), label.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return labels;
}

// Record the Playwright reporter's real step times, ancestry and outcomes in
// its test-runner trace format. No browser/network recorder observes private pages.
export function retainStepTrace(result: TestResult, file: string) {
  const screenshot = result.attachments.find((item) => item.name === 'masked-failure')?.path;
  if (result.retry !== 1 || !screenshot || process.env.RI_DIAGNOSTIC_TRACE === 'off') return;
  const labels = staticLabels(file);
  const events: object[] = [
    {
      version: 10,
      type: 'context-options',
      origin: 'testRunner',
      browserName: '',
      options: {},
      platform: process.platform,
      wallTime: result.startTime.getTime(),
      monotonicTime: 0,
      sdkLanguage: 'javascript',
    },
  ];
  let ordinal = 0;
  function record(step: TestStep, parentId?: string): string | undefined {
    const included = step.category === 'test.step' || step.category === 'expect';
    const callId = included ? 'step@' + ++ordinal : parentId;
    const label =
      step.location?.file === file
        ? labels.get(step.category + ':' + step.location.line)
        : undefined;
    const title = label ?? (step.category === 'expect' ? 'Assertion' : 'Test step');
    const startTime = step.startTime.getTime() - result.startTime.getTime();
    if (included)
      events.push({
        type: 'before',
        callId,
        parentId,
        startTime,
        class: 'Test',
        method: step.category,
        title,
        params: {},
      });
    let failedLabel: string | undefined;
    for (const child of step.steps) {
      const failure = record(child, callId);
      if (failure) failedLabel = failure;
    }
    if (included) {
      if (step.error) failedLabel ??= title;
      events.push({
        type: 'after',
        callId,
        endTime: startTime + step.duration,
        ...(failedLabel ? { error: { name: 'Error', message: failedLabel } } : {}),
      });
    }
    return failedLabel;
  }
  const failures = new Set(
    result.steps.map((step) => record(step)).filter((label) => label !== undefined),
  );
  if (result.errors.length) {
    for (const message of failures) events.push({ type: 'error', message, stack: [] });
  }
  const body = events.map((event) => JSON.stringify(event)).join('\n') + '\n';
  const directory = dirname(screenshot);
  const path = join(dirname(directory), 'trace.zip');
  writeFileSync(path, zipSync({ 'test.trace': strToU8(body) }));
  result.attachments.push({ name: 'trace', contentType: 'application/zip', path });
}
