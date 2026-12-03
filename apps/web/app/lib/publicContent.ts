import { v1BootstrapSchema, type V1Bootstrap } from '@radiant/shared/schemas/content';
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import { apiRequest } from './api';

type State = {
  data: V1Bootstrap | null;
  error: string;
  refresh: () => Promise<void>;
  lastEmail?: string;
};
const Context = createContext<State>({ data: null, error: '', refresh: async () => {} });
const maxAge = 40_000;
const recovery = 'Some content could not be refreshed. Please try again.';
declare global {
  var __radiantBootstrap: Promise<unknown> | undefined;
}

function initialPublication() {
  if (typeof document === 'undefined' || performance.now() >= maxAge) return null;
  const value = document.getElementById('studio-publication')?.textContent;
  if (!value) return null;
  try {
    return v1BootstrapSchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}

export function PublishedSnapshot({ data, children }: { data: V1Bootstrap; children: ReactNode }) {
  return createElement(
    Context.Provider,
    { value: { data, error: '', refresh: async () => {} } },
    children,
  );
}
export function PublicContentProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<V1Bootstrap | null>(initialPublication);
  const [lastEmail, setLastEmail] = useState(data?.config.publicContactEmail ?? '');
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Initial HTML ages from navigation start, including time spent before hydration.
  const deadline = useRef(data ? performance.timeOrigin + maxAge : 0);
  const active = useRef(false);
  const discard = useCallback(() => {
    clearTimeout(expiry.current);
    deadline.current = 0;
    setData(null);
    setError(recovery);
  }, []);
  const refresh = useCallback(async () => {
    // A tab return or an explicit retry starts a new read even if the previous one is still settling.
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const start = Date.now(),
      monotonic = performance.now();
    const timeout = setTimeout(() => {
      if (request.current !== controller) return;
      request.current = null;
      controller.abort();
      discard();
    }, 2000);
    try {
      const preload = globalThis.__radiantBootstrap;
      globalThis.__radiantBootstrap = undefined;
      const value = v1BootstrapSchema.parse(
        (preload && (await preload)) ??
          (await apiRequest('/public/v1/bootstrap', { signal: controller.signal })),
      );
      if (!active.current || request.current !== controller) return;
      const elapsed = Math.max(Date.now() - start, performance.now() - monotonic);
      if (elapsed >= 2000) {
        discard();
        return;
      }
      deadline.current = start + maxAge;
      clearTimeout(expiry.current);
      expiry.current = setTimeout(discard, maxAge - elapsed);
      setData(value);
      setLastEmail(value.config.publicContactEmail);
      setError('');
    } catch {
      if (active.current && request.current === controller) discard();
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) request.current = null;
    }
  }, [discard]);
  useEffect(() => {
    active.current = true;
    if (deadline.current)
      expiry.current = setTimeout(discard, Math.max(0, deadline.current - Date.now()));
    void refresh();
    const resume = () => {
      if (document.hidden) return;
      if (deadline.current && Date.now() >= deadline.current) discard();
      void refresh();
    };
    const interrupt = () => {
      request.current?.abort();
      request.current = null;
    };
    const visibility = () => {
      if (document.hidden) interrupt();
      else resume();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    const interval = setInterval(resume, 25000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', interrupt);
    window.addEventListener('pageshow', restore);
    window.addEventListener('focus', resume);
    return () => {
      active.current = false;
      interrupt();
      clearInterval(interval);
      clearTimeout(expiry.current);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', interrupt);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('focus', resume);
    };
  }, [refresh, discard]);
  return createElement(Context.Provider, { value: { data, error, refresh, lastEmail } }, children);
}
export function usePublicContent() {
  return useContext(Context);
}
