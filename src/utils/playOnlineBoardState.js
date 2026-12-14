export function shouldApplyAuthoritativeBoard(current, incoming) {
  if (!incoming?.fen) return false;
  const currentRevision = Number.isFinite(Number(current?.rev)) ? Number(current.rev) : -1;
  const incomingRevision = Number.isFinite(Number(incoming?.rev)) ? Number(incoming.rev) : -1;
  if (incomingRevision > currentRevision) return true;
  if (incomingRevision < currentRevision) return false;
  return !current?.fen || current.fen === incoming.fen;
}
