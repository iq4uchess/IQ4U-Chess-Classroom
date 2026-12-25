/* Lazy translation module discovery (Vite import.meta.glob) + cache + de-dupe.
 * No hardcoded language codes: the code is parsed from the filename and
 * validated against the registry.
 */
import { isValidLanguage } from "./languages.js";

const modules =
  typeof import.meta.glob === "function"
    ? import.meta.glob("/src/lessons/translations/*.js")
    : {};

/* filename: lesson-<id>.<code>.js  e.g. lesson-53.ta.js */
export function parseTranslationPath(path) {
  const base = path.split("/").pop() || path;
  const m = base.match(/^lesson-(.+)\.([a-z]{2,3})\.js$/);
  if (!m) return null;
  const lessonId = `lesson-${m[1]}`;
  const lang = m[2];
  if (!isValidLanguage(lang)) return null;
  return { lessonId, lang };
}

function moduleKey(lessonId, lang) {
  return `/src/lessons/translations/lesson-${String(lessonId).replace(/^lesson-/, "")}.${lang}.js`;
}

/* status: "available" | "unavailable" | "failed"
 * data: parsed module default (available) | null */
const cache = new Map(); /* key -> { status, data } (only terminal, valid results) */
const inFlight = new Map(); /* key -> Promise */

function cacheKey(lessonId, lang) {
  return `${lessonId}:${lang}`;
}

export async function loadTranslation(lessonId, lang) {
  if (!lessonId || !lang || lang === "en") {
    return { status: "available", data: null };
  }
  const key = cacheKey(lessonId, lang);
  if (cache.has(key)) return cache.get(key);
  if (inFlight.has(key)) return inFlight.get(key);

  const promise = (async () => {
    const importPath = moduleKey(lessonId, lang);
    const loader = modules[importPath];
    if (!loader) {
      /* Vite can rebuild the glob after a module is added or its dev cache is
       * refreshed. Keep a miss retryable instead of pinning English fallback
       * for the lifetime of this page. */
      return { status: "unavailable", data: null };
    }
    try {
      const mod = await loader();
      const data = mod?.default ?? null;
      if (!data || typeof data !== "object") {
        return { status: "failed", data: null }; /* not cached → retryable */
      }
      const result = { status: "available", data };
      cache.set(key, result);
      return result;
    } catch {
      return { status: "failed", data: null }; /* not cached → retryable */
    }
  })();

  inFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(key);
  }
}

export function clearTranslationCache() {
  cache.clear();
  inFlight.clear();
}
