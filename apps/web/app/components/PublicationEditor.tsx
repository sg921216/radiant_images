import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { apiRequest, APIError } from '../lib/api';

export type Reviewed<T> = { value: T; etag: string };
type Issues = Record<string, string>;
export type EditorFields<T> = {
  value: T;
  original: T;
  change: (value: T) => void;
  field: (key: string) => {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
  };
};
type Parsed =
  | { success: true; data: unknown }
  | {
      success: false;
      error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] };
    };
export function useOwnerRead<T>(read: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null),
    [error, setError] = useState('');
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    const latest = await read();
    if (sequence.current === request) {
      setValue(latest);
      setError('');
    }
    return latest;
  }, [read]);
  useEffect(() => {
    let active = true;
    void refresh().catch(() => {
      if (active) setError('The editor could not be loaded. Reload to try again.');
    });
    return () => {
      active = false;
    };
  }, [refresh]);
  return { value, refresh, error };
}
export function PublicationEditor<T>({
  title,
  saveLabel,
  path,
  publication,
  refresh,
  prepare,
  preview,
  children,
}: {
  title: string;
  saveLabel: string;
  path: string;
  publication: Reviewed<T>;
  refresh: () => Promise<Reviewed<T>>;
  prepare: (value: T) => Parsed;
  preview: (value: T) => ReactNode;
  children: (editor: EditorFields<T>) => ReactNode;
}) {
  // Keep the exact baseline the owner saw when typing, even if a sibling editor refreshes.
  const [draft, setDraft] = useState<{ original: Reviewed<T>; value: T } | null>(null);
  const [conflict, setConflict] = useState<{ latest?: Reviewed<T> } | null>(null);
  const [busy, setBusy] = useState(false),
    [issues, setIssues] = useState<Issues>({});
  const [message, setMessage] = useState(''),
    [saved, setSaved] = useState(false);
  const prefix = useId(),
    original = draft?.original ?? publication,
    value = draft?.value ?? publication.value;
  function change(next: T) {
    setDraft({ original, value: next });
    setIssues({});
    setMessage('');
    setSaved(false);
  }
  function report(fields: Issues, message: string) {
    setIssues(fields);
    setMessage(message);
    setSaved(false);
    const first = Object.keys(fields)[0];
    if (first) document.getElementById(prefix + first)?.focus();
  }
  async function readLatest() {
    try {
      setConflict({ latest: await refresh() });
    } catch {
      setConflict({});
      setMessage('The current publication could not be read. Keep your draft open and try again.');
    }
  }
  async function save() {
    if (busy || conflict) return;
    const parsed = prepare(value);
    if (!parsed.success) {
      const fields = Object.fromEntries(
        parsed.error.issues.map((i) => [i.path.join('.') || 'form', i.message]),
      );
      report(fields, '');
      return;
    }
    setBusy(true);
    setMessage('');
    setSaved(false);
    setIssues({});
    setDraft({ original, value });
    let committed = false;
    try {
      await apiRequest(path, {
        auth: true,
        method: 'PUT',
        ifMatch: original.etag,
        body: parsed.data,
      });
      committed = true;
      await refresh();
      setDraft(null);
      setSaved(true);
      setMessage('Saved. Public pages refresh within 60 seconds.');
    } catch (error) {
      if (!committed && error instanceof APIError && ![412, 428, 504].includes(error.status)) {
        report(error.fields ?? {}, error.message);
      } else {
        setMessage('Review the latest publication before saving again. Your draft is still open.');
        setConflict({});
        await readLatest();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby={prefix + 'heading'}>
      <h2 id={prefix + 'heading'}>{title}</h2>
      {(message || Object.keys(issues).length > 0) && (
        <div
          className={saved ? 'status-panel' : 'status-panel editor-warning'}
          role={saved ? 'status' : 'alert'}
        >
          {message}
          {Object.entries(issues).map(([key, error]) => (
            <p key={key} id={prefix + 'error-' + key}>
              {error}
            </p>
          ))}
        </div>
      )}
      <fieldset disabled={busy} aria-labelledby={prefix + 'heading'}>
        {children({
          value,
          original: original.value,
          change,
          field: (key) => ({
            id: prefix + key,
            'aria-invalid': Boolean(issues[key]),
            'aria-describedby': issues[key] ? prefix + 'error-' + key : undefined,
          }),
        })}
        <button type="button" disabled={Boolean(conflict)} onClick={() => void save()}>
          {saveLabel}
        </button>
      </fieldset>
      {conflict && (
        <section aria-label="Review published content">
          <h3>Review published content</h3>
          {conflict.latest ? (
            <>
              {preview(conflict.latest.value)}
              <p>Copy any changes you want to keep before replacing your draft.</p>
              <button
                disabled={busy}
                onClick={() => {
                  setDraft({ original: conflict.latest!, value: conflict.latest!.value });
                  setConflict(null);
                  setMessage('');
                  setIssues({});
                }}
              >
                Use published content
              </button>
            </>
          ) : (
            <button disabled={busy} onClick={() => void readLatest()}>
              Load published content
            </button>
          )}
        </section>
      )}
    </section>
  );
}

export function moveEarlier<T>(rows: T[], index: number) {
  const next = [...rows];
  if (index > 0) [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
  return next;
}
export function ordered<T extends { sortOrder: number }>(rows: T[]) {
  return rows.map((row, sortOrder) => ({ ...row, sortOrder }));
}
