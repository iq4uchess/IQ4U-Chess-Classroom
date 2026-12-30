export function currentlyReviewableGames(source) {
  // Manual-only retention policy: completed and LEFT (>=30 plies) games stay
  // visible for historical review beyond 48 hours until manually deleted via
  // Authorization Admin Database Cleanup. Historical visibility never makes a
  // finished game playable or resumable again (enforced by lifecycle status).
  return Object.fromEntries(Object.entries(source || {}).filter(([, game]) => (
    game != null && typeof game === "object"
  )));
}

export function currentlyReviewableTactics(source) {
  // Manual-only retention policy: temporary Tactics reviews stay eligible for
  // display until manually deleted. (Offline Tactics review selector remains
  // intentionally removed.)
  return Object.fromEntries(Object.entries(source || {}).filter(([, item]) => (
    item != null && typeof item === "object"
  )));
}
