import { resolveSyncDb, type D1DatabaseLike, type SyncEnv } from "./syncService";

export const DANMU_HIT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const DANMU_EMPTY_TTL_MS = 24 * 60 * 60 * 1000;
export const DANMU_SPARSE_TTL_MS = 24 * 60 * 60 * 1000;
export const DANMU_SPARSE_THRESHOLD = 50;
export const MAX_DANMU_CACHE_BYTES = 512_000;
const DANMU_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let lastDanmuCleanupAt = 0;

export interface DanmuCacheReadResult {
  payload: string;
  commentCount: number;
  isFresh: boolean;
}

function normalizeKeyToken(raw?: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function buildDanmuCacheKey(params: {
  id?: string;
  type: "movie" | "tv";
  title?: string;
  enTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
}): string {
  const id = String(params.id || "").trim();
  const season =
    typeof params.season === "number" &&
    Number.isFinite(params.season) &&
    params.season >= 1
      ? Math.floor(params.season)
      : 1;
  const episode =
    typeof params.episode === "number" &&
    Number.isFinite(params.episode) &&
    params.episode >= 1
      ? Math.floor(params.episode)
      : 1;

  if (/^\d+$/.test(id)) {
    return params.type === "tv"
      ? `tv:${id}:s${season}:e${episode}`
      : `movie:${id}`;
  }

  const title =
    normalizeKeyToken(params.title) || normalizeKeyToken(params.enTitle);
  const yearMatch = String(params.year || "").match(/(19|20)\d{2}/);
  const year = yearMatch ? yearMatch[0] : "";
  const base = `${params.type}:${title}:${year}`;
  return params.type === "tv" ? `${base}:s${season}:e${episode}` : base;
}

function getCacheDb(
  env: Record<string, unknown> | undefined,
  useReplica: boolean
): Pick<D1DatabaseLike, "prepare"> | null {
  try {
    return resolveSyncDb(
      { ...(env as SyncEnv), allowMemoryFallback: true },
      useReplica
    );
  } catch {
    return null;
  }
}

export async function readDanmuCache(
  env: Record<string, unknown> | undefined,
  cacheKey: string
): Promise<DanmuCacheReadResult | null> {
  if (!cacheKey) return null;
  const db = getCacheDb(env, true);
  if (!db) return null;
  try {
    const row = await db
      .prepare(
        "SELECT payload, comment_count, expires_at FROM danmu_cache WHERE cache_key = ? LIMIT 1"
      )
      .bind(cacheKey)
      .first<{
        payload?: unknown;
        comment_count?: unknown;
        expires_at?: unknown;
      }>();
    if (!row || typeof row.payload !== "string" || !row.payload) {
      return null;
    }
    const expiresAt = Number(row.expires_at || 0);
    const commentCount = Number(row.comment_count || 0);
    return {
      payload: row.payload,
      commentCount: Number.isFinite(commentCount) ? commentCount : 0,
      isFresh: Number.isFinite(expiresAt) && expiresAt > Date.now(),
    };
  } catch {
    return null;
  }
}

export async function writeDanmuCache(
  env: Record<string, unknown> | undefined,
  cacheKey: string,
  payload: string,
  commentCount: number,
  ttlMs: number
): Promise<void> {
  if (
    !cacheKey ||
    !payload ||
    new TextEncoder().encode(payload).byteLength > MAX_DANMU_CACHE_BYTES
  ) {
    return;
  }
  const db = getCacheDb(env, false);
  if (!db) return;
  const now = Date.now();
  const safeCount = Number.isFinite(commentCount)
    ? Math.max(0, Math.floor(commentCount))
    : 0;
  try {
    await db
      .prepare(
        "INSERT OR REPLACE INTO danmu_cache (cache_key, payload, comment_count, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .bind(cacheKey, payload, safeCount, now + ttlMs, now)
      .run();

    if (now - lastDanmuCleanupAt >= DANMU_CLEANUP_INTERVAL_MS) {
      lastDanmuCleanupAt = now;
      try {
        await db
          .prepare(
            "DELETE FROM danmu_cache WHERE cache_key IN (SELECT cache_key FROM danmu_cache WHERE expires_at <= ? LIMIT 200)"
          )
          .bind(now)
          .run();
      } catch {
        // Non-fatal cleanup error
      }
    }
  } catch {
    // Non-fatal cache write error
  }
}
