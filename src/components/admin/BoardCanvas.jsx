function BoardCanvas({ boardIndex, size, setRef, unavailable = false }) {
  return (
    <div style={{ width: "100%", minWidth: 0, display: "flex", justifyContent: "center", alignItems: "center", paddingBottom: 22 }}>
      <div style={{ width: `min(100%, ${size}px)`, aspectRatio: "1 / 1", flex: "0 1 auto", position: "relative" }}>
        <div ref={setRef} style={{ width: "100%", height: "100%", visibility: unavailable ? "hidden" : "visible" }} />
        {unavailable && (
          <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 20, boxSizing: "border-box", textAlign: "center", background: "#fef2f2", color: "#991b1b", fontWeight: 700, border: "1px solid #fecaca", borderRadius: 8 }}>
            Board unavailable while this account is in Teacher Panel.
          </div>
        )}
      </div>
    </div>
  );
}

export default BoardCanvas;
