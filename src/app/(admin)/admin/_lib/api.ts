"use client";

/** The CSRF token the server set at sign-in (readable cookie), echoed in a header on every change. */
function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)rd_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

/** Client-side calls to /api/v1 with the session cookie. Throws an Error with the server's message. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET") headers["x-csrf-token"] = csrfToken();
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
  return json as T;
}
