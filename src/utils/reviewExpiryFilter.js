export function currentlyReviewableGames(source, now = Date.now()) {
  return Object.fromEntries(Object.entries(source || {}).filter(([, game]) => {
    const status = game?.status;
    const finished = game?.finished === true || status === "finished";
    // Active games are always reviewable while in progress; they are not subject
    // to the 48-hour review expiry and must not be hidden by null reviewExpiresAt.
    if (!finished && status !== "left") return true;
    const expiresAt = Number(game?.reviewExpiresAt);
    // Missing/null/invalid expiry for finished/left games cannot be verified as
    // unexpired, so the game stays hidden until the index is repaired.
    return Number.isFinite(expiresAt) && expiresAt > now;
  }));
}

export function currentlyReviewableTactics(source, now = Date.now()) {
  return Object.fromEntries(Object.entries(source || {}).filter(([, item]) => {
    const expiresAt = Number(item?.reviewExpiresAt);
    return Number.isFinite(expiresAt) && expiresAt > now;
  }));
}
