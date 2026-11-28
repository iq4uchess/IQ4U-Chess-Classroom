function WatchSelector({ boardIndex, boardSize = 520, value, watchableStudents, onlineTeachers = [], savedPlayGames = [], liveGames, liveBoardsMap, resolveStudentName, onChange }) {
  return (
    <select
      data-testid={boardIndex === 0 ? "watch-select" : undefined}
      title="Watch: Select student / game"
      value={value}
      onChange={(e) => onChange(boardIndex, e.target.value)}
      style={{ width: `min(100%, ${boardSize}px)`, boxSizing: "border-box", margin: "0 auto 8px" }}
    >
      <option value="">Watch: Select game</option>
      <optgroup label="Online Students">
        {watchableStudents.length === 0 && <option disabled>— No students online —</option>}
        {watchableStudents.map((u) => {
          const lbLabel = liveBoardsMap?.[u.uid]?.label;
          const label = u.label || resolveStudentName(u.uid) || u.uid;
          return (
            <option key={u.uid} value={`student:${u.uid}`}>
              {lbLabel ? `Live: ${label}` : `Student: ${label}`} · Online
            </option>
          );
        })}
      </optgroup>
      <optgroup label={`Online Teachers & Platform Admins (${onlineTeachers.length})`}>
        {onlineTeachers.length === 0 && <option disabled>— No teachers online —</option>}
        {onlineTeachers.map((teacher) => (
          <option key={`teacher-${teacher.uid}`} value={`student:${teacher.uid}`}>
            {teacher.roles?.platformAdmin ? "Platform Admin" : "Teacher"}: {teacher.email?.split("@")[0] || teacher.displayName || teacher.uid} · Online{teacher.page === "/admin" ? " · In Teacher Panel" : ""}{teacher.isSelf ? " · You" : ""}
          </option>
        ))}
      </optgroup>
      <optgroup label="Live Games">
        {liveGames.length === 0 && savedPlayGames.length === 0 && <option disabled>— No live games —</option>}
        {savedPlayGames.map((game) => (
          <option key={`saved-${game.uid}`} value={`saved:${game.uid}`}>
            Saved: {game.label || resolveStudentName(game.uid) || game.uid}
          </option>
        ))}
        {(console.log("[ROOM DEBUG] RENDER", JSON.stringify({
          timestamp: Date.now(),
          renderedRoomIds: liveGames.map((game) => game.roomId)
        })), liveGames.map((g) => {
          const names = (g.participants || []).map((uid) => {
            const student = watchableStudents.find((o) => o.uid === uid);
            return student?.label || resolveStudentName(uid) || uid;
          });
          const roomLabel = Object.values(liveBoardsMap || {}).find((b) => b?.roomId === g.roomId)?.label || null;
          const label = roomLabel || (names.length > 0 ? names.join(" vs ") : g.roomId);
          return <option key={g.roomId} value={`room:${g.roomId}`}>{label}</option>;
        }))}
      </optgroup>
    </select>
  );
}

export default WatchSelector;
