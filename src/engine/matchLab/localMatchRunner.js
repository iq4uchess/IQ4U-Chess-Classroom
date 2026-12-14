export function moveFromUci(uci) {
  if (typeof uci !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci)) return null;
  return { from: uci.slice(0, 2).toLowerCase(), to: uci.slice(2, 4).toLowerCase(), ...(uci[4] ? { promotion: uci[4].toLowerCase() } : {}) };
}

export function getChessResult(chess) {
  if (chess.isCheckmate()) return chess.turn() === "w" ? "0-1" : "1-0";
  if (chess.isDraw()) return "1/2-1/2";
  return "*";
}

export async function runLocalEngineMatch({ chess, adapters, settingsByColor, isCurrent = () => true, onThinking = () => {}, onMove = () => {} }) {
  let turnCount = 0;
  while (!chess.isGameOver()) {
    if (!isCurrent()) return { status: "aborted", result: "*", turnCount };
    const color = chess.turn() === "w" ? "white" : "black";
    const adapter = adapters[color];
    if (!adapter) throw new Error(`No engine is configured for ${color}.`);
    onThinking({ color, turnCount, fen: chess.fen() });
    const uci = await adapter.requestBestMove(chess.fen(), settingsByColor[color]);
    if (!isCurrent()) return { status: "aborted", result: "*", turnCount };
    const candidate = moveFromUci(uci);
    if (!candidate) throw new Error(`${color} engine returned no legal move.`);
    let move;
    try { move = chess.move(candidate); } catch { move = null; }
    if (!move) throw new Error(`${color} engine returned an illegal move (${uci}).`);
    turnCount += 1;
    onMove({ color, move, fen: chess.fen(), turnCount, result: getChessResult(chess) });
  }
  const result = getChessResult(chess);
  return { status: result === "1/2-1/2" ? "draw" : "complete", result, turnCount };
}
