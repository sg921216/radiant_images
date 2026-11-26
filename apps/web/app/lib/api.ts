import { clearToken, getToken } from './auth';
export const API_ORIGIN = import.meta.env?.VITE_API_ORIGIN || 'http://127.0.0.1:8787';
export class APIError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    public retryable?: boolean,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
type RequestOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
  ifMatch?: string;
};
async function request<T>(
  path: string,
  options: RequestOptions,
): Promise<{ value: T; etag: string | null }> {
  const headers = new Headers();
  if (options.ifMatch) headers.set('If-Match', options.ifMatch);
  if (options.auth) {
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const isForm = options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers.set('Content-Type', 'application/json');
  const response = await fetch(API_ORIGIN + path, {
    method: options.method ?? 'GET',
    headers,
    body:
      options.body === undefined
        ? null
        : isForm
          ? (options.body as FormData)
          : JSON.stringify(options.body),
    signal: options.signal ?? null,
    cache: 'no-store',
    credentials: 'omit',
  });
  if (options.auth && [401, 403].includes(response.status)) {
    clearToken();
    window.dispatchEvent(new Event('owner-session-ended'));
  }
  const etag = response.headers.get('ETag');
  if (response.status === 204) return { value: undefined as T, etag };
  const data: unknown = await response.json();
  if (!response.ok) {
    const fault = (
      data as {
        error?: {
          code?: string;
          message?: string;
          fields?: Record<string, string>;
          retryable?: boolean;
        };
      } | null
    )?.error;
    throw new APIError(
      response.status,
      fault?.code ?? 'request_failed',
      fault?.message ?? 'The request could not be completed.',
      fault?.fields,
      fault?.retryable,
      /^\d+$/.test(response.headers.get('Retry-After') ?? '')
        ? Number(response.headers.get('Retry-After'))
        : undefined,
    );
  }
  return { value: data as T, etag };
}
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await request<T>(path, options)).value;
}
export async function editorRequest<T>(path: string, options: RequestOptions = {}) {
  const { value, etag } = await request<T>(path, { ...options, auth: true });
  if (!etag || !/^"[0-9a-f]{32}"$/.test(etag))
    throw new Error('The current edit version could not be read. Reload the editor before saving.');
  return { value, etag };
}
