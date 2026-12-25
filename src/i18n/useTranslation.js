import { useEffect, useRef, useState } from "react";
import { loadTranslation } from "./translationLoader.js";

/* Loads the translation override for a lesson+language with stale-response
 * protection. A late result is applied only if it still matches the current
 * request identity (lesson + language + sequence). */
export function useTranslation(lessonId, lang) {
  const [state, setState] = useState({ lessonId: null, lang: null, status: "idle", override: null });
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    if (!lessonId || !lang || lang === "en") {
      setState({ lessonId, lang, status: "available", override: null });
      return undefined;
    }
    setState({ lessonId, lang, status: "loading", override: null });
    let active = true;
    loadTranslation(lessonId, lang).then((res) => {
      if (!active || seq !== seqRef.current) return; /* stale */
      setState({ lessonId, lang, status: res.status, override: res.data });
    });
    return () => {
      active = false;
      /* invalidate in-flight result for this request */
      if (seq === seqRef.current) seqRef.current += 1;
    };
  }, [lessonId, lang]);

  /* Effects run after render. Hide an override from the previous lesson or
   * language immediately, before the new request effect has reset the state. */
  if (state.lessonId !== lessonId || state.lang !== lang) {
    return { status: "loading", override: null };
  }
  return state;
}
