// Play page — identity pill (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.2 of
// .kilo/plans/play-refactor-plan.md). Zero logic: DOM, className, inline style,
// `aria-label`/`title` and element ordering are byte-identical to the original JSX
// block. The `user?.email` read stays in the orchestrator and arrives here as `email`;
// the "No email found" fallback is display text and lives with the markup, exactly as
// the inline expression rendered it.
function IdentityPill({ email }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", border: "1px solid #dfe3e8", borderRadius: 999, background: "#f8fafc" }}>
        <span
          aria-label="Online"
          title="Online"
          style={{ width: 10, height: 10, borderRadius: "50%", background: "#22c55e", display: "inline-block" }}
        />
        <span style={{ fontSize: 13, fontWeight: 500 }}>{email || "No email found"}</span>
      </div>
    </div>
  );
}

export default IdentityPill;
