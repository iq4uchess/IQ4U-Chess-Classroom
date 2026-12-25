// Tactics page — header (presentational only).
// Extracted verbatim from src/pages/tactics.jsx (phase U1 of
// .kilo/plans/tactics-refactor-plan.md). Zero logic: DOM, className, inline style,
// `aria-label`/`title` and element ordering are byte-identical to the original JSX
// block (`:1254-1282`). `user` and `navigate` stay in the orchestrator and arrive
// here as props; the `navigate("/")` call and `user?.email || "No email found"`
// fallback render exactly as the inline expression did.
function TacticsHeader({ user, navigate }) {
  return (
    <>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
        <div style={{ width: "min(1080px, 96vw)", display: "flex", justifyContent: "flex-start" }}>
          <button
            onClick={() => navigate("/")}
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
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", border: "1px solid #dfe3e8", borderRadius: 999, background: "#f8fafc" }}>
          <span
            aria-label="Online"
            title="Online"
            style={{ width: 10, height: 10, borderRadius: "50%", background: "#22c55e", display: "inline-block" }}
          />
          <span style={{ fontSize: 13, fontWeight: 500 }}>{user?.email || "No email found"}</span>
        </div>
      </div>
    </>
  );
}

export default TacticsHeader;
