export const emailToName = (value) => {
  if (!value) return "";
  return String(value).includes("@") ? String(value).split("@")[0] : String(value);
};

export const getStudentLabel = (uid, boardEmail, presenceEmail, profileMap, liveBoardsMap) => {
  if (!uid) return "";
  const profile = profileMap?.[uid] || {};
  const email = profile?.email || boardEmail || presenceEmail || "";
  if (profile?.displayName) return profile.displayName;
  if (boardEmail && boardEmail.includes("@")) return emailToName(boardEmail);
  if (presenceEmail && presenceEmail.includes("@")) return emailToName(presenceEmail);
  if (email) return emailToName(email);
  const board = liveBoardsMap?.[uid] || {};
  if (board?.label) return board.label;
  return uid;
};

export const resolveStudentName = (uid, profileMap, liveBoardsMap, onlineUsers) => {
  if (!uid) return "";
  try {
    const prof = profileMap?.[uid] || {};
    if (prof?.displayName) return prof.displayName;
    if (prof?.email) return emailToName(prof.email);
    const lb = liveBoardsMap?.[uid] || {};
    if (lb?.label) return lb.label;
    if (lb?.email) return emailToName(lb.email);
    const online = onlineUsers.find((o) => o.uid === uid) || {};
    if (online?.email) return emailToName(online.email);
    return uid;
  } catch {
    return uid;
  }
};

export const getPresenceInfo = (uid, onlineUsers) => {
  if (!uid) return null;
  return onlineUsers.find((u) => u.uid === uid) || null;
};

export const getWatchedStudentName = (i, watchTargets, profileMap, liveBoardsMap) => {
  try {
    const t = watchTargets?.current?.[i];
    if (!t) return "";
    if (t.type === "student") {
      const uid = t.id;
      const prof = profileMap?.[uid] || {};
      if (prof?.displayName) return prof.displayName;
      if (prof?.email) return emailToName(prof.email);
      const lb = liveBoardsMap?.[uid] || {};
      if (lb?.email) return emailToName(lb.email);
      return uid || "";
    }
    if (t.type === "room") return `room:${t.id}`;
  } catch {}
  return "";
};
