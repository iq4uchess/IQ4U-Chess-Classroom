import { analyzePosition } from "./opportunityRuleEngine.js";

self.onmessage = (event) => {
  const { id, payload } = event.data || {};
  try { self.postMessage({ id, result: analyzePosition(payload) }); }
  catch (error) { self.postMessage({ id, error: error?.message || "Analysis failed" }); }
};
