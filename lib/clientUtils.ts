"use client";

export interface ParsedApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

/**
 * Parses a fetch Response without throwing on non-JSON error bodies.
 * Always preserves server-provided HTTP error messages so UI only shows
 * "Network error" when fetch() itself fails to connect.
 */
export async function parseApiResponse<T>(
  res: Response,
  fallbackMessage: string
): Promise<ParsedApiResult<T>> {
  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (res.ok) {
    return { ok: true, status: res.status, data: parsed as T };
  }

  const serverError =
    parsed &&
    typeof parsed === "object" &&
    "error" in parsed &&
    typeof (parsed as { error?: unknown }).error === "string"
      ? (parsed as { error: string }).error
      : null;

  return {
    ok: false,
    status: res.status,
    data: null,
    error: serverError || `${fallbackMessage} (HTTP ${res.status})`,
  };
}

/**
 * Removes all student reservation caches and legacy keys from localStorage
 * and deletes any cached private API responses from Cache Storage.
 * Pass keepStudentId when logging in as a student to wipe only other accounts' caches.
 */
export function clearStudentLocalData(keepStudentId?: string): void {
  if (typeof window === "undefined") return;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (key === "dormdine_student" || key === "dormDineReservations") {
        keysToRemove.push(key);
      } else if (key.startsWith("dormDineReservations_")) {
        const expectedKey = keepStudentId
          ? `dormDineReservations_${keepStudentId}`
          : null;
        if (!expectedKey || key !== expectedKey) {
          keysToRemove.push(key);
        }
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors in private browsing modes
  }

  if (typeof caches !== "undefined") {
    void caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map(async (name) => {
            const cache = await caches.open(name);
            const requests = await cache.keys();
            await Promise.all(
              requests
                .filter((req) => {
                  const url = new URL(req.url);
                  return (
                    url.pathname.startsWith("/api/reservations") ||
                    url.pathname.startsWith("/api/auth/")
                  );
                })
                .map((req) => cache.delete(req))
            );
          })
        )
      )
      .catch(() => {
        // Ignore cache cleanup errors
      });
  }
}
