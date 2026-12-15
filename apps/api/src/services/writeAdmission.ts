import type { Env } from '../env';

function operationKind(method: string, path: string) {
  if (method === 'PUT' && /^\/admin\/clients\/[^/]+\/?$/.test(path)) return 'client-edit';
  if (method === 'PUT' && /^\/admin\/config\/?$/.test(path)) return 'settings';
  if (path.startsWith('/admin/gallery')) return 'media';
  if (path === '/inquiries' || path === '/client-session/request-code' || path.endsWith('/emails'))
    return 'mail';
  return 'application';
}

// Owner reads update session activity. Admit the complete request, including
// authentication and any delegated work, before the first potential effect.
export async function withWriteAdmission(
  request: Request,
  env: Env,
  handle: (bindings: Env) => Response | Promise<Response>,
) {
  const path = new URL(request.url).pathname;
  if (
    !env.RELEASE_TARGET ||
    request.method === 'OPTIONS' ||
    (['GET', 'HEAD'].includes(request.method) &&
      (path.startsWith('/public/') || path.startsWith('/images/') || path === '/pricing'))
  )
    return handle(env);
  const coordinator = () => env.SCHEDULED_OPERATIONS.getByName('recovery');
  const operationId = await coordinator()
    .beginWrite(operationKind(request.method, path))
    .catch(() => null);
  if (!operationId)
    return Response.json(
      {
        error: {
          code: 'maintenance',
          message: 'The website is temporarily unavailable. Try again shortly.',
        },
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': env.WEB_ORIGIN,
          'Retry-After': '5',
        },
      },
    );
  // A dropped execution must leave the admission discoverable for reconciliation.
  const response = await handle({ ...env, releaseOperationId: operationId });
  await coordinator().finishWrite(operationId);
  return response;
}
