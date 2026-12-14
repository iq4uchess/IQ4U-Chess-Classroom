export const getEngineStatusDetails = (status) => {
  switch (status) {
    case "analyzing":
      return { label: "Analyzing...", color: "#2563eb", bg: "#eff6ff" };
    case "waiting":
      return { label: "Waiting...", color: "#b45309", bg: "#fffbeb" };
    case "ready":
      return { label: "Engine Ready", color: "#15803d", bg: "#f0fdf4" };
    case "memory-error":
      return {
        label: "Memory Error",
        color: "#b91c1c",
        bg: "#fef2f2",
        message: "Stockfish could not allocate the selected Hash. Your saved setting was kept. Choose a lower Hash and turn the engine on again.",
      };
    case "error":
      return {
        label: "Engine Error",
        color: "#b91c1c",
        bg: "#fef2f2",
        message: "The Stockfish worker stopped unexpectedly. Your saved Hash setting was kept. Check the engine assets or choose a lower Hash and retry.",
      };
    case "stopped":
    default:
      return { label: "Stopped", color: "#64748b", bg: "#f8fafc" };
  }
};
