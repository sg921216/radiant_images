import { apiRequest } from './api';
type BrowserAccess = { generation: string; rememberedAccess?: string; expiresAt?: string };
export async function sessionKey(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return (
    'radiant.session.' +
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  );
}
export function readAccess(key: string): BrowserAccess {
  const value = localStorage.getItem(key);
  if (value) {
    const state = JSON.parse(value);
    if (typeof state?.generation === 'string') return state;
  }
  return { generation: '' };
}
export const sessionCall = (action: string, body: Record<string, string>) =>
  apiRequest<unknown>('/client-session/' + action, { method: 'POST', body });
export function retireGrant(token: string, grant: string) {
  return sessionCall('forget', { token, rememberedAccess: grant }).catch(() => {});
}

/** Each reading is relative to request dispatch, independent of the device's UTC offset. */
export function displayClock() {
  const origin = performance.timeOrigin,
    wallStart = Date.now(),
    monoStart = performance.now();
  let lastWall = wallStart,
    lastMono = monoStart,
    charged = 0;
  return (budget: number) => {
    const wall = Date.now(),
      mono = performance.now();
    const dw = wall - wallStart,
      dm = mono - monoStart;
    if (
      ![origin, wallStart, monoStart, wall, mono, budget].every(Number.isFinite) ||
      origin !== performance.timeOrigin ||
      wall < lastWall ||
      mono < lastMono ||
      Math.abs(dw - dm) > 250
    )
      return NaN;
    lastWall = wall;
    lastMono = mono;
    charged = Math.max(charged, dw, dm);
    return budget - charged;
  };
}
