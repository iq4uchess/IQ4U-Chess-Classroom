import { useEffect } from "react";

import {
  terminateStockfishWorker
} from "../engine/stockfish/workerFactory.js";
import { terminateAdminHistoryWorker } from "../services/adminHistoryNormalization.js";

// Engine teardown (P29) — E12.
//
// Unmount-only cleanup: clears every pending analyze timeout, every keep-alive
// interval, and terminates every Stockfish worker. Moved byte-for-byte from
// admin.jsx (empty dependency array, cleanup-only effect) so the global effect
// order L1 -> E1 -> E2 -> E3 ... -> E8 -> E9 -> ... -> E12 is preserved: this
// hook is called at the E12 slot (last effect in Admin).
export function useEngineTeardown({
  analyzeTimersRef,
  keepAliveTimersRef,
  engineWorkersRef
}) {
  useEffect(() => {
    return () => {
      analyzeTimersRef.current.forEach((t) => t && clearTimeout(t));
      keepAliveTimersRef.current.forEach((t) => t && clearInterval(t));
      engineWorkersRef.current.forEach((w) => {
        terminateStockfishWorker(w);
      });
      // Release the lazily created history-normalization worker on unmount; it is
      // recreated on demand. Pending normalizations fall back to the main thread.
      terminateAdminHistoryWorker();
    };
  }, []);
}
