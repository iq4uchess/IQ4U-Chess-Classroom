import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { DEFAULT_LANGUAGE, isLanguageEnabled } from "./languages";

/* Language preference is device-local and UID-scoped so unrelated users on the
 * same browser never share a preference. No Firebase traffic is involved. */
const STORAGE_PREFIX = "iq4u_lesson_language_v1";

function storageKey(uid) {
  return `${STORAGE_PREFIX}_${uid || "anon"}`;
}

function readPreferred(uid) {
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (raw && isLanguageEnabled(raw)) return raw;
  } catch {
    /* localStorage unavailable/blocked — fall through to default */
  }
  return DEFAULT_LANGUAGE;
}

function writePreferred(uid, code) {
  try {
    window.localStorage.setItem(storageKey(uid), code);
  } catch {
    /* ignore write failures (private mode / quota) — in-memory state still works */
  }
}

const LanguageContext = createContext({
  preferredLang: DEFAULT_LANGUAGE,
  setPreferredLang: () => {},
});

export function LanguageProvider({ children }) {
  const { user } = useAuth();
  const uid = user?.uid || "anon";

  const [preferredLang, setLangState] = useState(() => readPreferred(uid));

  /* Re-read when the active account changes (login / logout / account switch).
   * We only ever write on an explicit selection, so auth-loading states can
   * never overwrite another user's stored preference. */
  useEffect(() => {
    setLangState(readPreferred(uid));
  }, [uid]);

  const setPreferredLang = useCallback(
    (code) => {
      if (!isLanguageEnabled(code)) return;
      setLangState(code);
      writePreferred(uid, code);
    },
    [uid],
  );

  const value = useMemo(
    () => ({ preferredLang, setPreferredLang }),
    [preferredLang, setPreferredLang],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}