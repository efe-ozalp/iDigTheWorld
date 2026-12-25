import type { Env } from '../worker/env.js';
import { HttpError } from './http.js';

type SecretName = 'COOKIE_SECRET' | 'NETWORK_SALT';

/** A required secret. On a developer's machine a stand-in is used; anywhere else a missing one is an error. */
export function secret(env: Env, name: SecretName): string {
  const value = env[name]?.trim();
  if (value) return value;
  if (env.ENVIRONMENT === 'development') return `development-only-${name}`;
  console.error(`[config] ${name} is not set`);
  throw new HttpError(503, 'unavailable');
}

/** HMAC-SHA-256 of a text: how tokens, keys and network addresses are turned into something safe to store. */
export async function hmac(key: string, text: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(text)));
}

/** Random bytes as URL-safe text. 16 bytes gives 22 characters. */
export function randomId(bytes = 16): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
