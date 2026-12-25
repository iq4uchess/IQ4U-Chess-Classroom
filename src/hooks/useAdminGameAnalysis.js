import { useEffect, useRef, useState } from "react";
import { analyzeGameWithStockfish, parseGameNotation } from "../services/adminGameAnalysisService.js";

export function useAdminGameAnalysis() {
  const [input, setInput] = useState("");
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ completed: 0, total: 0, depth: null });
  const [result, setResult] = useState(null);
  const abortRef = useRef(null);

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus("idle");
  };

  const submit = async () => {
    if (status === "running") return;
    setError("");
    setResult(null);
    setProgress({ completed: 0, total: 0, depth: null });
    let game;
    try {
      game = parseGameNotation(input);
    } catch (parseError) {
      setError(parseError.message || "Could not read game data.");
      setStatus("error");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("running");
    try {
      const analysis = await analyzeGameWithStockfish({
        game,
        signal: controller.signal,
        onProgress: (next) => setProgress(next),
      });
      setResult(analysis);
      setStatus("complete");
    } catch (analysisError) {
      if (controller.signal.aborted) setStatus("idle");
      else {
        setError(analysisError.message || "Game analysis failed.");
        setStatus("error");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const clear = () => {
    cancel();
    setInput("");
    setResult(null);
    setError("");
    setProgress({ completed: 0, total: 0, depth: null });
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  return { input, setInput, status, error, progress, result, submit, cancel, clear };
}
