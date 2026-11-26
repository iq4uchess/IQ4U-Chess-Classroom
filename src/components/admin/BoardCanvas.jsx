function BoardCanvas({ boardIndex, size, setRef }) {
  return (
    <div style={{ width: "100%", display: "flex", justifyContent: "center", alignItems: "center", paddingBottom: 22 }}>
      <div ref={setRef} style={{ width: size, height: size, maxWidth: "100%" }} />
    </div>
  );
}

export default BoardCanvas;
