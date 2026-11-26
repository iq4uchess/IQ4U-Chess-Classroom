// Play page — Back bar (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.1 of
// .kilo/plans/play-refactor-plan.md). Zero logic: DOM, className, inline style and
// element ordering are byte-identical to the original JSX block. The navigate("/")
// call stays in the orchestrator and arrives here as `onBack`.
function BackBar({ onBack }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
      <div style={{ width: "min(1080px, 96vw)", display: "flex", justifyContent: "flex-start" }}>
        <button
          onClick={onBack}
          style={{
            padding: "6px 14px",
            borderRadius: 8,
            border: "1px solid #1f77cf",
            background: "linear-gradient(145deg, #1c7fd1, #2ea0f5)",
            color: "#fff",
            fontWeight: 600,
            boxShadow: "0 6px 14px rgba(25,117,193,0.28)"
          }}
        >
          Back
        </button>
      </div>
    </div>
  );
}

export default BackBar;
