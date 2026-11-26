import { useEffect, useState } from "react";

function HeaderBar({
  viewMode,
  boardCount,
  matchLinks,
  matchLinkExpiry,
  matchClockMinutes,
  onMatchClockMinutesChange,
  creatingMatchLink,
  teacherName,
  onBack,
  onViewMode,
  onBoardCountChange,
  onGenerateLink,
  onCopyLink,
  onLogout
}) {
  const [boardCountDraft, setBoardCountDraft] = useState(String(boardCount));

  useEffect(() => {
    setBoardCountDraft(String(boardCount));
  }, [boardCount]);

  const commitBoardCount = () => onBoardCountChange(boardCountDraft);

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <strong>Admin - Teacher Panel</strong>
          <div style={{ display: "flex", gap: 6, marginLeft: 12, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => onViewMode("grid")} style={{ padding: "6px 8px", borderRadius: 6, background: viewMode === "grid" ? "#e6f0ff" : "transparent" }}>Grid</button>
            <button onClick={() => onViewMode("list")} style={{ padding: "6px 8px", borderRadius: 6, background: viewMode === "list" ? "#e6f0ff" : "transparent" }}>List</button>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 4, fontSize: 13, whiteSpace: "nowrap" }}>
              Number of boards
              <input
                aria-label="Number of boards"
                data-testid="admin-board-count"
                type="number"
                min="1"
                max="12"
                step="1"
                value={boardCountDraft}
                onChange={(event) => setBoardCountDraft(event.target.value)}
                onBlur={commitBoardCount}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                style={{ width: 58, padding: "5px 6px", borderRadius: 6, border: "1px solid #cbd5e1" }}
              />
            </label>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13 }}>
            Minutes per player
            <input aria-label="Match clock minutes" type="number" min="1" max="180" step="1" value={matchClockMinutes} onChange={(event) => onMatchClockMinutesChange(event.target.value)} style={{ width: 56, padding: "5px 6px", borderRadius: 6, border: "1px solid #cbd5e1" }} />
          </label>
          <button onClick={onGenerateLink} disabled={creatingMatchLink}>
            {creatingMatchLink ? "Creating link..." : "Generate link"}
          </button>
          {matchLinks ? (
            <button
              onClick={onCopyLink}
              title="Copy link"
            >
              Copy Link
            </button>
          ) : null}
          <span style={{ fontSize: 13, color: "#444" }}>
            Teacher: <strong>{teacherName || "unknown"}</strong>
          </span>
          <button onClick={onLogout}>Logout</button>
        </div>
      </div>
      {matchLinks ? (
        <div style={{ marginTop: 8, fontSize: 12, color: "#334155", display: "grid", gap: 4 }}>
          <div><strong>White:</strong> <a href={matchLinks.white}>{matchLinks.white}</a></div>
          <div><strong>Black:</strong> <a href={matchLinks.black}>{matchLinks.black}</a></div>
          <div><strong>Valid until:</strong> {new Date(matchLinkExpiry).toLocaleString()}</div>
        </div>
      ) : null}
    </div>
  );
}

export default HeaderBar;
