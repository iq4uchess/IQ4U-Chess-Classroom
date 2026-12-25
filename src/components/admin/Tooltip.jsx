function Tooltip({ label, children }) {
  return (
    <span title={label} style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4, cursor: "help" }}>
      {children}
      <span style={{
        fontSize: 10,
        fontWeight: 700,
        color: "#888",
        background: "#f5f6f8",
        borderRadius: "50%",
        width: 14,
        height: 14,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        lineHeight: 1,
        flexShrink: 0
      }}>?</span>
    </span>
  );
}

export default Tooltip;
