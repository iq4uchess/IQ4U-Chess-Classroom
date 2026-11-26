export const getEngineStatusDetails = (status) => {
  switch (status) {
    case "analyzing":
      return { label: "Analyzing...", color: "#2563eb", bg: "#eff6ff" };
    case "waiting":
      return { label: "Waiting...", color: "#b45309", bg: "#fffbeb" };
    case "ready":
      return { label: "Engine Ready", color: "#15803d", bg: "#f0fdf4" };
    case "stopped":
    default:
      return { label: "Stopped", color: "#64748b", bg: "#f8fafc" };
  }
};
