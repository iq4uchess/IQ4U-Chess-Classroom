import { Component, lazy, Suspense, useEffect, useState } from "react";

const TrainingPanel = lazy(() => import("./TrainingPanel.jsx"));

class TrainingPanelLoadBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" style={statusStyle}>
          Training panel could not be loaded.
        </div>
      );
    }
    return this.props.children;
  }
}

const statusStyle = {
  position: "fixed",
  right: 12,
  bottom: 12,
  zIndex: 9994,
  padding: "8px 12px",
  borderRadius: 8,
  background: "#172033",
  color: "#fff",
  fontSize: 13,
  pointerEvents: "none",
};

export default function LazyTrainingPanel({ open, ...panelProps }) {
  const [hasBeenOpened, setHasBeenOpened] = useState(open);

  useEffect(() => {
    if (open) setHasBeenOpened(true);
  }, [open]);

  if (!hasBeenOpened && !open) return null;

  return (
    <TrainingPanelLoadBoundary>
      <Suspense fallback={<div role="status" style={statusStyle}>Loading training panel…</div>}>
        <TrainingPanel {...panelProps} open={open} />
      </Suspense>
    </TrainingPanelLoadBoundary>
  );
}
