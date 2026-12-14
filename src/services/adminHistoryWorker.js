import { normalizeCanonicalHistory } from "../domain/moveHistory.js";

self.onmessage = (event) => {
  const { id, raw } = event.data || {};
  try {
    self.postMessage({ id, history: normalizeCanonicalHistory(raw) });
  } catch (error) {
    self.postMessage({ id, error: error?.message || "Could not load notation." });
  }
};
