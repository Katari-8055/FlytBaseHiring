/** Plain HTTP to the backend. Every call is kept as evidence. */
import { config, protocol } from '../config';

export interface ApiResult<T = any> {
  status: number;
  body: T;
}

export const apiLog: string[] = [];

export async function call<T = any>(method: string, path: string, body?: unknown, key?: string): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key !== undefined) headers[protocol.keyHeader] = key;
  const res = await fetch(`${config.api}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  apiLog.push(`${new Date().toISOString()} ${method} ${path} -> ${res.status}`);
  return { status: res.status, body: json };
}

export const get = async <T = any>(path: string, key?: string) => (await call<T>('GET', path, undefined, key)).body;
