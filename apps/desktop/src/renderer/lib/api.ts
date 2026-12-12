import { useAuth } from "../auth/account.ts";
import type { AppType } from "@expojet/api-contract";
import { hc } from "hono/client";
import { requestDeadline } from "./requestDeadline.ts";

async function sessionToken(getToken: GetToken, signal: AbortSignal) {
  if (signal.aborted) throw new Error("Couldn’t connect to sign-in. Please try again.");
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("Couldn’t connect to sign-in. Please try again."));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([getToken(), aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export function createApiClient(getToken: () => Promise<string | null>) {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (!apiUrl) throw new Error("Set VITE_API_URL in apps/desktop/.env to connect to the API.");
  return hc<AppType>(apiUrl, {
    fetch: async (input: string | Request | URL, init?: RequestInit) => {
      const readOnly = !init?.method || init.method.toUpperCase() === "GET";
      const deadline = requestDeadline(init?.signal);
      try {
        const token = await sessionToken(getToken, deadline.signal);
        if (!token) throw new Error("Your session ended. Sign in again to continue.");
        const headers = new Headers(init?.headers);
        headers.set("authorization", `Bearer ${token}`);
        return await fetch(input, { ...init, headers, ...(readOnly ? { signal: deadline.signal } : {}) });
      } catch (error) {
        if (readOnly && deadline.expired && !init?.signal?.aborted) throw new Error("Couldn’t reach Mates. Please try again.");
        throw error;
      } finally {
        deadline.dispose();
      }
    },
  });
}

export type ApiClient = ReturnType<typeof createApiClient>;

export function useApi(): ApiClient {
  const { getToken } = useAuth();
  return createApiClient(() => getToken());
}

export type GetToken = () => Promise<string | null>;

export async function apiFetch(getToken: GetToken, path: string, init: RequestInit = {}): Promise<Response> {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (!apiUrl) throw new Error("Set VITE_API_URL in apps/desktop/.env to connect to the API.");
  const deadline = requestDeadline(init.signal);
  let token: string | null;
  try {
    token = await sessionToken(getToken, deadline.signal);
  } finally {
    deadline.dispose();
  }
  if (!token) throw new Error("Your session ended. Sign in again to continue.");
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  return fetch(`${apiUrl.replace(/\/$/, "")}${path}`, { ...init, headers });
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function ensureOk(response: Response, fallback: string): Promise<Response> {
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null;
  throw new ApiError(body?.error?.message ?? fallback, response.status, body?.error?.code ?? "unknown");
}

export async function read<T>(response: { ok: boolean; json(): Promise<unknown> }, fallback: string): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !body) throw new Error(body?.error?.message ?? fallback);
  return body;
}
