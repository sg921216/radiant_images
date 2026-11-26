import { useCallback, useState } from 'react';
import { APIError, editorRequest } from './api';

type Reviewed<T> = { value: T; etag: string };
export function usePublicationDrafts<T>() {
  const [tags, setTags] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<Record<string, Reviewed<T> | null>>({});
  const remember = useCallback((path: string, etag: string) => {
    setTags((previous) => ({ ...previous, [path]: etag }));
  }, []);
  async function readWinner(path: string) {
    const latest = await editorRequest<T>(path);
    setConflicts((previous) => ({ ...previous, [path]: latest }));
  }
  async function save(path: string, body: unknown) {
    if (!tags[path] || path in conflicts)
      throw new Error('Review the current publication before saving.');
    try {
      const saved = await editorRequest<T>(path, { method: 'PUT', ifMatch: tags[path], body });
      remember(path, saved.etag);
      return saved.value;
    } catch (error) {
      if (
        !(error instanceof APIError) ||
        error.status === 412 ||
        error.status === 428 ||
        error.status === 504
      ) {
        setConflicts((previous) => ({ ...previous, [path]: null }));
        await readWinner(path).catch(() => {
          /* The owner can retry the read with the draft open. */
        });
      }
      throw error;
    }
  }
  function accept(path: string) {
    const latest = conflicts[path];
    if (!latest) throw new Error('Load the current publication before continuing.');
    remember(path, latest.etag);
    setConflicts((previous) => {
      const next = { ...previous };
      delete next[path];
      return next;
    });
    return latest.value;
  }
  return { remember, save, conflicts, readWinner, accept };
}
