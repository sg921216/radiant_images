import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { captureDeployment } from './release-capture';

export function releaseControlConfig(service: string) {
  if (typeof service !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(service))
    throw Error('Invalid API service name');
  return {
    name: 'radiant-release-control',
    compatibility_date: '2026-11-13',
    workers_dev: false,
    preview_urls: false,
    observability: { enabled: false },
    services: [{ binding: 'CONTROL', service, entrypoint: 'ReleaseOperations', remote: true }],
  };
}

type Binding = { CONTROL: { fetch(request: Request): Promise<Response> } };
type Control = Parameters<typeof captureDeployment>[1];
async function attach(configPath: string): Promise<{ env: Binding; dispose(): Promise<void> }> {
  const { getPlatformProxy } = await import('wrangler');
  return getPlatformProxy<Binding>({
    configPath,
    persist: false,
    remoteBindings: true,
    envFiles: [],
  });
}

// This adapter has no listener or public URL. Only send the credential to the
// named service binding in the checked target's control configuration.
export async function withReleaseControl<T>(
  scope: { configPath: string; service: string; releaseId: string; credential: string },
  run: (control: Control) => Promise<T>,
  connect = attach,
) {
  const { configPath, service, releaseId, credential } = scope;
  if (
    typeof releaseId !== 'string' ||
    typeof credential !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(releaseId) ||
    !/^[\x21-\x7e]+$/.test(credential) ||
    !isDeepStrictEqual(JSON.parse(readFileSync(configPath, 'utf8')), releaseControlConfig(service))
  )
    throw Error('Invalid release control scope');
  const proxy = await connect(configPath);
  try {
    return await run(async (route, body) => {
      const read = route === 'release/mode' || route === 'schedules/status';
      if (
        !/^[a-z-]+(?:\/[a-z-]+){1,2}$/.test(route) ||
        (read ? body !== undefined : !body || Reflect.get(body, 'releaseId') !== releaseId)
      )
        throw Error('Unexpected private release request');
      return proxy.env.CONTROL.fetch(
        new Request('https://control.invalid/v1/' + route, {
          method: read ? 'GET' : 'POST',
          redirect: 'manual',
          headers: {
            Authorization: 'Bearer ' + credential,
            ...(!read && { 'Content-Type': 'application/json' }),
          },
          ...(!read && { body: JSON.stringify(body) }),
        }),
      );
    });
  } finally {
    await proxy.dispose();
  }
}
