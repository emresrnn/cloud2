interface Entry<T> {
  value?: T;
  expires: number;
  pending?: Promise<T>;
}

/**
 * Small TTL cache with in-flight de-duplication, so many viewers asking for
 * the same thing at once cause a single upstream request.
 */
export class TtlCache {
  private entries = new Map<string, Entry<unknown>>();

  constructor(private readonly maxEntries = 2000) {}

  async get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const hit = this.entries.get(key) as Entry<T> | undefined;
    if (hit) {
      if (hit.pending) return hit.pending;
      if (hit.expires > now) return hit.value as T;
    }
    const pending = load().then(
      (value) => {
        this.entries.set(key, { value, expires: Date.now() + ttlMs });
        this.trim();
        return value;
      },
      (err) => {
        this.entries.delete(key);
        throw err;
      },
    );
    this.entries.set(key, { expires: 0, pending });
    return pending;
  }

  private trim() {
    if (this.entries.size <= this.maxEntries) return;
    const extra = this.entries.size - this.maxEntries;
    let i = 0;
    for (const key of this.entries.keys()) {
      if (i++ >= extra) break;
      this.entries.delete(key);
    }
  }
}

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new HttpError(res.status, `${res.status} from ${new URL(url).host}`);
  return (await res.json()) as T;
}
