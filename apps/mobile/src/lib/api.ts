import type { ApiError, ErrorCode } from '@poker/protocol';
import { API_URL } from './config';
import { getState } from './store';

export class ApiFailure extends Error {
  code: ErrorCode;
  constructor(error: ApiError) { super(error.message); this.code = error.code; }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const token = getState().token;
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiFailure({ code: 'internal', message: 'Cannot reach the server. Check your connection.' });
  }
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new ApiFailure(json?.error ?? { code: 'internal', message: `Request failed (${response.status})` });
  }
  return json as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export function newKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
