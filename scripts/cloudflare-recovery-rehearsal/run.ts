import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { cloudflareReader, collectOperations, inspectOperations } from '../operations-monitor';
import { recoveryDirectory } from './config';

const [action, clock = '0'] = process.argv.slice(2);
const root = 'http://127.0.0.1:8797';
const directory = recoveryDirectory(process.env.RI_RECOVERY_RUN);
const at = new Date().toISOString();
let result: unknown;
if (action === 'monitor' || action === 'monitor-s3') {
  if (!/^(0|32)$/.test(clock))
    throw new Error('Only real time or the 32-day retention fixture clock is supported.');
  const manifest = JSON.parse(readFileSync(`${directory}/manifest.json`, 'utf8')) as {
    accountId: string;
    name: string;
  };
  if (action === 'monitor-s3' && existsSync('.env.recovery-monitor'))
    process.loadEnvFile('.env.recovery-monitor');
  const read =
    action === 'monitor-s3'
      ? cloudflareReader({
          accountId: manifest.accountId,
          bucket: `${manifest.name}-recovery`,
          accessKeyId: process.env.R2_MONITOR_ACCESS_KEY_ID ?? '',
          secretAccessKey: process.env.R2_MONITOR_SECRET_ACCESS_KEY ?? '',
        })
      : async (path: string) => {
          const response = await fetch(root + path, { signal: AbortSignal.timeout(30_000) });
          if (!response.ok) throw new Error('Independent binding observation failed.');
          return response.json();
        };
  result = inspectOperations(
    await collectOperations(read),
    new Date(Date.now() + Number(clock) * 86_400_000),
  );
} else if (action === 'questionnaire-check') {
  const run = process.env.RI_RECOVERY_RUN;
  if (!run || process.argv.length !== 3)
    throw new Error('Select the disposable run and supply the private fixture on stdin.');
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new Error('Invalid private questionnaire fixture.');
  }
  if (
    !input ||
    !['submitted', 'expired', 'pending', 'deleted'].includes(input.caseId) ||
    typeof input.ownerToken !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(input.ownerToken)
  )
    throw new Error('Invalid private questionnaire fixture.');
  const { ownerToken, ...sample } = input;
  const response = await fetch(root + '/questionnaire-check', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Rehearsal-Run': run,
      Authorization: 'Bearer ' + ownerToken,
    },
    body: JSON.stringify(sample),
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  });
  const receipt = await response.json().catch(() => null);
  const ok =
    response.status === 200 &&
    receipt !== null &&
    typeof receipt === 'object' &&
    'ok' in receipt &&
    receipt.ok === true &&
    'caseId' in receipt &&
    receipt.caseId === sample.caseId;
  result = { caseId: sample.caseId, ok, status: response.status };
  if (!ok) process.exitCode = 1;
} else if (action === 'capacity') {
  const run = process.env.RI_RECOVERY_RUN;
  if (!run || clock !== 'seed')
    throw new Error('Select the disposable run and capacity seed action.');
  const response = await fetch(root + '/capacity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': run },
    body: JSON.stringify({ action: 'seed' }),
    signal: AbortSignal.timeout(120000),
  });
  result = await response.json();
  if (!response.ok) process.exitCode = 1;
} else if (action === 'recovery-copy') {
  const [operation, selector, option] = process.argv.slice(3);
  const run = process.env.RI_RECOVERY_RUN;
  if (
    !run ||
    !operation ||
    !['capture', 'restore', 'prepare', 'reconcile', 'reopen'].includes(operation) ||
    ['restore', 'prepare', 'reconcile'].includes(operation) !== Boolean(selector) ||
    (option && (!['restore', 'prepare'].includes(operation) || option !== 'private-only'))
  )
    throw new Error('Choose a disposable run and valid copy operation.');
  const response = await fetch(root + '/recovery-copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': run },
    body: JSON.stringify({
      action: operation,
      ...(selector ? (operation === 'restore' ? { key: selector } : { bookmark: selector }) : {}),
      ...(option ? { authoritative: false } : {}),
    }),
    signal: AbortSignal.timeout(120000),
  });
  result = await response.json();
  if (!response.ok) process.exitCode = 1;
} else if (action === 'v1-bookmark') {
  const [operation, selector] = process.argv.slice(3);
  const run = process.env.RI_RECOVERY_RUN;
  if (!run || !selector || !['seed', 'prepare', 'reconcile'].includes(operation ?? ''))
    throw new Error(
      'Choose the disposable run, bookmark action and clock instant or provider bookmark.',
    );
  const response = await fetch(root + '/v1-bookmark', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': run },
    body: JSON.stringify({
      action: operation,
      ...(operation === 'seed' ? { at: selector } : { bookmark: selector }),
    }),
    signal: AbortSignal.timeout(120000),
  });
  result = await response.json();
  if (!response.ok) process.exitCode = 1;
} else if (action === 'old-schema') {
  const [operation, selector, source] = process.argv.slice(3);
  if (
    source &&
    (source !== 'private-only' || !['restore-copy', 'prepare-bookmark'].includes(operation ?? ''))
  )
    throw new Error('Invalid recovery source option.');
  if (
    !operation ||
    !['prepare-bookmark', 'reconcile-bookmark', 'restore-copy', 'reopen'].includes(operation)
  )
    throw new Error('Choose a documented 001 recovery operation.');
  if (operation !== 'reopen' && !selector) throw new Error('A recovery point is required.');
  const body = {
    action: operation,
    ...(source ? { authoritative: false } : {}),
    ...(operation === 'reopen'
      ? {}
      : operation === 'restore-copy'
        ? { key: selector }
        : { bookmark: selector }),
  };
  const response = await fetch(root + '/old-schema', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  result = await response.json();
  if (!response.ok) process.exitCode = 1;
} else if (action === 'cron-receipt') {
  result = await (
    await fetch(`${root}/objects/rehearsal/cron.json`, { signal: AbortSignal.timeout(30_000) })
  ).json();
} else {
  if (
    !action ||
    !/^(seed|backup|delete|restore|unsafe|retention|retry|healthy|cron-on|cron-off|stale|recover-monitor|provider-delete|provider-reconcile|checklist-proof|empty)$/.test(
      action,
    )
  )
    throw new Error('Choose a documented rehearsal action.');
  const response = await fetch(`${root}/${action}`, {
    method: 'POST',
    signal: AbortSignal.timeout(120_000),
  });
  result = await response.json();
  if (!response.ok) process.exitCode = 1;
}
const record = {
  at,
  action,
  ...(['old-schema', 'v1-bookmark', 'recovery-copy', 'capacity', 'questionnaire-check'].includes(
    action ?? '',
  )
    ? {}
    : { clockOffsetDays: Number(clock) }),
  result,
};
appendFileSync(`${directory}/results.jsonl`, JSON.stringify(record) + '\n');
console.log(JSON.stringify(record));
