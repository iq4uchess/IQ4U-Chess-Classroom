import { useEffect, useMemo, useRef, useState } from "react";

const INITIAL_OPTIONS = 48;

function normalizeText(value) {
  return String(value || "").toLocaleLowerCase();
}

function WatchSelector({ boardIndex, boardSize = 520, value, watchableStudents = [], onlineTeachers = [], savedPlayGames = [], tacticsReviews = [], liveGames = [], liveBoardsMap = {}, resolveStudentName, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(INITIAL_OPTIONS);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const groups = useMemo(() => {
    const studentsByUid = new Map(watchableStudents.map((student) => [student.uid, student]));
    const studentOptions = watchableStudents.map((student) => ({
      value: `student:${student.uid}`,
      label: `Student: ${student.label || resolveStudentName?.(student.uid) || student.uid} · Online`,
      search: `${student.uid} ${student.email || ""} ${student.label || ""}`
    }));
    const teacherOptions = onlineTeachers.map((teacher) => ({
      value: `student:${teacher.uid}`,
      label: `${teacher.roles?.platformAdmin ? "Platform Admin" : "Teacher"}: ${teacher.email?.split("@")[0] || teacher.displayName || teacher.uid} · Online${teacher.page === "/admin" ? " · In Teacher Panel" : ""}${teacher.isSelf ? " · You" : ""}`,
      search: `${teacher.uid} ${teacher.email || ""} ${teacher.displayName || ""} teacher platform admin`
    }));
    const savedOptions = savedPlayGames.map((game) => ({
      value: `saved:${game.uid}:${game.gameId}`,
      label: `${(game.email?.includes("@") ? game.email.split("@")[0] : "") || game.label || resolveStudentName?.(game.uid) || game.uid} · Offline · ${game.finished ? "Finished" : "Left"}`,
      search: `${game.uid} ${game.gameId} ${game.email || ""} ${game.label || ""} offline ${game.finished ? "finished" : "left"}`
    }));
    const tacticsOptions = tacticsReviews.map((item) => {
      const studentLabel = (item.email?.includes("@") ? item.email.split("@")[0] : "") || item.label || resolveStudentName?.(item.uid) || item.uid;
      const resultText = item.result === "solved" ? "Solved" : item.result === "resigned" ? "Resigned" : "Failed";
      return {
        value: `tactics:${item.uid}:${item.attemptId}`,
        label: `${studentLabel} · Tactics #${item.puzzleId} · ${resultText} · ${item.accuracy}%`,
        search: `${item.uid} ${item.attemptId} ${item.puzzleId} ${item.email || ""} ${studentLabel} tactics ${resultText}`
      };
    });
    const roomOptions = liveGames.map((game) => {
      const participants = (game.participants || []).map((participant) => typeof participant === "string" ? participant : participant?.uid).filter(Boolean);
      const names = participants.map((uid) => studentsByUid.get(uid)?.label || resolveStudentName?.(uid) || uid);
      const roomLabel = game.meta?.label || game.label;
      return {
        value: `room:${game.roomId}`,
        label: roomLabel || (names.length ? names.join(" vs ") : game.roomId),
        search: `${game.roomId} ${names.join(" ")} ${roomLabel || ""} live game`
      };
    });
    return [
      { label: "Online Students", empty: "No students online", options: studentOptions },
      { label: `Online Teachers & Platform Admins (${onlineTeachers.length})`, empty: "No teachers online", options: teacherOptions },
      { label: "Offline Student Games", empty: "No offline student games", options: savedOptions },
      { label: "Offline Tactics Reviews", empty: "No tactics reviews", options: tacticsOptions },
      { label: "Live Games", empty: "No live games", options: roomOptions }
    ];
  }, [watchableStudents, onlineTeachers, savedPlayGames, tacticsReviews, liveGames, resolveStudentName]);

  const filteredGroups = useMemo(() => {
    const normalizedQuery = normalizeText(query).trim();
    return groups.map((group) => ({
      ...group,
      options: normalizedQuery
        ? group.options.filter((option) => normalizeText(`${option.label} ${option.search}`).includes(normalizedQuery))
        : group.options
    }));
  }, [groups, query]);
  const filteredOptions = useMemo(() => filteredGroups.flatMap((group) => group.options), [filteredGroups]);
  const selectedOption = useMemo(() => groups.flatMap((group) => group.options).find((option) => option.value === value), [groups, value]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const openPicker = () => {
    setQuery("");
    setVisibleCount(INITIAL_OPTIONS);
    setActiveIndex(0);
    setOpen(true);
  };

  const chooseOption = (option) => {
    onChange(boardIndex, option?.value || "");
    setQuery("");
    setOpen(false);
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown" && filteredOptions.length) {
      event.preventDefault();
      if (!open) openPicker();
      setActiveIndex((index) => Math.min(filteredOptions.length - 1, index + 1));
    } else if (event.key === "ArrowUp" && filteredOptions.length) {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" && open && filteredOptions.length) {
      event.preventDefault();
      chooseOption(filteredOptions[Math.min(activeIndex, filteredOptions.length - 1)]);
    }
  };

  let renderedOptionCount = 0;
  return (
    <div ref={rootRef} style={{ position: "relative", width: `min(100%, ${boardSize}px)`, boxSizing: "border-box", margin: "0 auto 8px", zIndex: open ? 20 : 1 }}>
      <input
        ref={searchRef}
        type="text"
        role="combobox"
        aria-label="Watch: Select student / game"
        aria-expanded={open}
        aria-controls={`watch-options-${boardIndex}`}
        aria-autocomplete="list"
        data-testid={boardIndex === 0 ? "watch-select" : undefined}
        placeholder="Watch: Select student / game"
        value={open ? query : (selectedOption?.label || (value ? value : ""))}
        onFocus={() => { if (!open) openPicker(); }}
        onClick={() => { if (!open) openPicker(); }}
        onChange={(event) => { setQuery(event.target.value); setVisibleCount(INITIAL_OPTIONS); setActiveIndex(0); }}
        onKeyDown={handleKeyDown}
        style={{ width: "100%", minHeight: 42, boxSizing: "border-box", padding: "9px 36px 9px 12px", border: "1px solid #94a3b8", borderRadius: 8, background: "#fff", color: "#0f172a", fontSize: 14 }}
      />
      {value && !open && (
        <button type="button" aria-label="Clear watched student or game" onClick={() => chooseOption(null)} style={{ position: "absolute", right: 34, top: 7, border: 0, background: "transparent", color: "#475569", fontSize: 20, lineHeight: 1, padding: 4, cursor: "pointer" }}>×</button>
      )}
      <span aria-hidden="true" style={{ position: "absolute", right: 12, top: 13, color: "#64748b", pointerEvents: "none" }}>⌄</span>
      {open && (
        <div id={`watch-options-${boardIndex}`} role="listbox" aria-label="Students and games" onScroll={(event) => {
          const element = event.currentTarget;
          if (element.scrollHeight - element.scrollTop - element.clientHeight < 80) setVisibleCount((count) => Math.min(filteredOptions.length, count + INITIAL_OPTIONS));
        }} style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, maxHeight: 320, overflowY: "auto", overscrollBehavior: "contain", border: "1px solid #94a3b8", borderRadius: 8, background: "#fff", boxShadow: "0 12px 28px rgba(15,23,42,.24)", padding: "5px 0", zIndex: 50 }}>
          {filteredGroups.map((group) => {
            if (!group.options.length) return null;
            const remaining = Math.max(0, visibleCount - renderedOptionCount);
            const options = group.options.slice(0, remaining);
            const startIndex = renderedOptionCount;
            renderedOptionCount += options.length;
            if (!options.length) return null;
            return (
              <div key={group.label} role="group" aria-label={group.label}>
                <div style={{ position: "sticky", top: 0, padding: "7px 12px 5px", background: "#f1f5f9", color: "#475569", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em" }}>{group.label}</div>
                {options.map((option, index) => {
                  const optionIndex = startIndex + index;
                  return (
                    <div key={option.value} role="option" data-watch-value={option.value} aria-selected={option.value === value} onMouseEnter={() => setActiveIndex(optionIndex)} onClick={() => chooseOption(option)} style={{ padding: "9px 12px", minHeight: 38, boxSizing: "border-box", cursor: "pointer", color: "#0f172a", background: optionIndex === activeIndex ? "#e0f2fe" : option.value === value ? "#eff6ff" : "#fff", fontSize: 14 }}>
                      {option.label}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {filteredOptions.length === 0 && <div role="status" style={{ padding: "12px", color: "#64748b", fontSize: 13 }}>{query ? "No matching students or games" : "Loading online students…"}</div>}
        </div>
      )}
    </div>
  );
}

export default WatchSelector;
