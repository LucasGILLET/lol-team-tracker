export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try { data = await res.json(); } catch { /* réponse vide */ }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error || `Erreur ${res.status}`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
