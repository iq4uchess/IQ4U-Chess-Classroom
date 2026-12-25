import { Profiler } from "react";
import { recordAdminRender } from "../../utils/adminPerformanceMetrics.js";

const enabled = typeof import.meta.env !== "undefined"
  && import.meta.env.DEV
  && import.meta.env.VITE_ADMIN_PERF_METRICS === "true";

function onRender(id, phase, actualDuration, baseDuration) {
  recordAdminRender(id, phase, actualDuration, baseDuration);
}

export default function AdminPerfProfiler({ id, children }) {
  if (!enabled) return children;
  return <Profiler id={id} onRender={onRender}>{children}</Profiler>;
}
