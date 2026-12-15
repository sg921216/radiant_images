import { compareOriginal, type Profiles, type Comparison } from './receipt-review';
import type { preview } from '../trial-receipt-review';
import { trialExample, trialLabels } from './inquiry-cases';

const files = document.querySelector<HTMLInputElement>('#files')!;
const paste = document.querySelector<HTMLTextAreaElement>('#paste')!;
const status = document.getElementById('status')!;
const summary = document.getElementById('summary')!;
const panel = document.getElementById('panel')!;
const table = document.querySelector('tbody')!;
const reset = document.querySelector<HTMLButtonElement>('#reset')!;
const refresh = document.querySelector<HTMLButtonElement>('#refresh')!;
let profiles: Profiles | undefined;
let checks: (Comparison | null)[] = [];
let dirty = false;
let busy = false;
let retry = false;
function show(report: ReturnType<typeof preview>) {
  document.getElementById('title')!.textContent = report.locked
    ? 'Local email results'
    : 'Remaining cases';
  const total = report.rows.length;
  const matched = report.rows.filter((r) => !r.issues.length).length;
  const complete = report.locked && total > 0 && matched === total && !report.invalid;
  panel.hidden = complete;
  document.querySelector('h1')!.textContent = complete
    ? 'Email checks passed'
    : 'Check the inquiry emails';
  document.getElementById('instructions')!.hidden = complete;
  refresh.hidden = report.locked;
  status.className = complete ? 'good' : '';
  table.replaceChildren();
  for (const item of report.rows) {
    const row = table.insertRow();
    const time = (date: string | null) => date?.slice(11, -1) ?? '—';
    row.insertCell().textContent = item.caseId;
    row.insertCell().textContent = time(item.submitted);
    row.insertCell().textContent = time(item.receivedAt);
    row.insertCell().textContent =
      item.elapsedMs === null ? '—' : (item.elapsedMs / 1000).toFixed(3) + ' s';
    const cell = row.insertCell();
    cell.className = item.issues.length ? (item.receivedAt ? 'error' : '') : 'good';
    cell.textContent = item.issues.join(' · ') || 'Matched';
    if (!item.issues.length) {
      const { lines } = trialExample(item.caseId);
      const checked = lines.map((line) => line.split(':')[0]!);
      const omitted = trialLabels.filter((name) => !checked.includes(name));
      const details = document.createElement('details');
      const caption = document.createElement('summary');
      caption.textContent = checked.length + ' fields checked';
      const list = document.createElement('p');
      list.textContent =
        'Matched ' +
        checked.join(', ') +
        '.' +
        (omitted.length ? ' Confirmed absent ' + omitted.join(', ') + '.' : '');
      details.appendChild(caption);
      details.appendChild(list);
      cell.appendChild(details);
    }
  }
  retry = !report.locked && report.rows.some((r) => !r.submitted && r.receivedAt);
  if (report.locked) {
    status.textContent =
      matched +
      ' of ' +
      total +
      (total === 1 ? ' email' : ' emails') +
      ' matched locally' +
      (complete ? '. Every field and delivery time passed. No further action is needed.' : '.');
    summary.className = '';
    summary.textContent =
      'Trial stopped with ' +
      (report.recorded + total) +
      ' of 10 submissions and ' +
      report.recorded +
      (report.recorded === 1 ? ' official receipt.' : ' official receipts.') +
      ' The trial can no longer record receipts, so this run cannot qualify. Do not send or resend any case.' +
      (report.invalid ? ' Check the imported originals for unrecognized messages.' : '');
    return;
  }
  status.textContent =
    report.recorded +
    ' previously recorded · ' +
    matched +
    ' of ' +
    report.rows.length +
    ' remaining cases matched';
  summary.className = report.ready ? 'good' : report.invalid ? 'error' : '';
  summary.textContent = report.ready
    ? 'All ten checks passed. Review the results and tell the operator whether you accept.'
    : report.invalid
      ? report.invalid +
        ' original(s) could not be matched to an outstanding case. Clear imports and use the complete originals.'
      : matched === report.rows.length
        ? 'Waiting for trial qualification. No receipts were changed.'
        : 'Pending review. Check any differences and keep all original messages.';
}
async function update() {
  if (busy) return;
  busy = true;
  refresh.disabled = true;
  const revision = checks;
  const saving = dirty;
  status.textContent = 'Checking the submission times…';
  summary.className = '';
  summary.textContent = 'Review in progress.';
  try {
    const response = await fetch('/review', {
      method: saving ? 'POST' : 'GET',
      headers: { 'X-Local-Review': '1', 'Content-Type': 'application/json' },
      ...(saving ? { body: JSON.stringify(revision) } : {}),
      cache: 'no-store',
      redirect: 'error',
    });
    if (!response.ok) throw Error('Trial read unavailable');
    const data = (await response.json()) as {
      profiles: Profiles;
      checks: (Comparison | null)[];
      report: ReturnType<typeof preview> | null;
    };
    profiles = data.profiles;
    if (revision === checks) {
      checks = data.checks;
      dirty = false;
      if (data.report) show(data.report);
      else {
        retry = true;
        table.replaceChildren();
        status.textContent =
          'In the signed-in Admin tab, open Settings and choose Approve read-only access. You can import files now.';
        const count = checks.filter(Boolean).length;
        const invalid = checks.length - count;
        summary.textContent =
          count +
          (count === 1 ? ' original' : ' originals') +
          ' read locally. ' +
          (invalid ? invalid + ' unreadable. ' : '') +
          'Waiting for owner approval to verify the trial.';
      }
    }
    files.disabled = false;
    paste.disabled = false;
  } catch {
    status.textContent = 'Cannot verify the active run. Check the owner approval and refresh.';
    summary.textContent = 'Waiting for a verified trial read. No receipts were changed.';
    retry = true;
  } finally {
    busy = false;
    refresh.disabled = false;
    reset.disabled = !checks.length;
    if (checks !== revision && dirty) void update();
  }
}
let imports = Promise.resolve();
function add(items: (File | string)[]) {
  imports = imports.then(async () => {
    if (!profiles || !items.length) return;
    if (checks.length + items.length > 20) {
      status.textContent =
        'Too many messages. Clear imports and select only the outstanding cases.';
      return;
    }
    const batch = [];
    for (const item of items) {
      try {
        const raw = typeof item === 'string' ? item : item.size <= 262144 ? await item.text() : '';
        batch.push(await compareOriginal(raw, profiles));
      } catch {
        batch.push(null);
      }
    }
    checks = [...checks, ...batch];
    dirty = true;
    await update();
  });
}
files.addEventListener('change', () => {
  add(Array.from(files.files ?? []));
  files.value = '';
});
paste.addEventListener('paste', (event) => {
  event.preventDefault();
  add([event.clipboardData?.getData('text/plain') ?? '']);
});
paste.addEventListener('beforeinput', (event) => event.preventDefault());
paste.addEventListener('input', () => {
  paste.value = '';
});
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  panel.classList.add('drag');
});
document.addEventListener('dragleave', () => panel.classList.remove('drag'));
document.addEventListener('drop', (event) => {
  event.preventDefault();
  panel.classList.remove('drag');
  add(Array.from(event.dataTransfer?.files ?? []));
});
reset.onclick = () => {
  checks = [];
  dirty = true;
  void update();
};
refresh.onclick = () => void update();
setInterval(() => {
  if (retry && document.visibilityState === 'visible') void update();
}, 60000);
void update();
