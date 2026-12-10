/** Plain HTTP to the backend. Every call is kept as evidence (without any key). */
import { config } from '../config';

export interface ApiResult<T = any> {
  status: number;
  body: T;
}

export const apiLog: string[] = [];

export async function call<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiResult<T>> {
  const res = await fetch(`${config.api}${path}`, {
    method,
    headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  // Invite and review tokens are secrets too: keep them out of the evidence.
  apiLog.push(`${new Date().toISOString()} ${method} ${path.replace(/\/(invites|review)\/[^/]+/, '/$1/…')} -> ${res.status}`);
  return { status: res.status, body: json };
}

export const get = async <T = any>(path: string, headers?: Record<string, string>) => (await call<T>('GET', path, undefined, headers)).body;
