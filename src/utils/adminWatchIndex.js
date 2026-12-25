const SUMMARY_FIELDS = [
  "fen", "drawings", "lastMove", "lastSan", "lastUci", "page", "roomId",
  "source", "adminAction", "updatedAt", "email", "label", "gameId", "puzzlesCount",
  "incorrectCount", "rating", "balance"
];

/** Keep the Admin directory lightweight: never include move histories or archives here. */
export function toAdminStudentSummary(uid, source = {}) {
  const summary = { uid: String(uid || "") };
  for (const field of SUMMARY_FIELDS) {
    if (source[field] !== undefined) summary[field] = source[field];
  }
  const fen = source.fen || source.state?.fen;
  if (fen) summary.fen = fen;
  if (source.playTraining?.adminScore || source.playTraining?.session) {
    summary.playTraining = { adminScore: source.playTraining.adminScore || null };
    const session = source.playTraining.session;
    if (session && typeof session === "object") {
      summary.playTraining.session = {
        enabled: session.enabled === true,
        scoreOnly: session.scoreOnly === true,
        opportunityValidationEnabled: session.opportunityValidationEnabled === true,
        studentOpportunityDetectionEnabled: session.studentOpportunityDetectionEnabled === true,
        trainingColor: session.trainingColor === "white" || session.trainingColor === "black" ? session.trainingColor : null,
        gameId: session.gameId || null,
        roomId: session.roomId || null,
        level: session.level || null,
        originalFen: session.originalFen || null,
        phase: session.phase || null,
        stageLabel: session.stageLabel || null,
        topic: session.topic || "",
        status: session.status || "",
        updatedAt: session.updatedAt || 0,
        opportunities: Array.isArray(session.opportunities)
          ? session.opportunities.map((opportunity) => ({
            id: opportunity?.id || "",
            name: opportunity?.name || ""
          }))
          : [],
        submissions: Array.isArray(session.submissions)
          ? session.submissions.map((submission) => ({
            submissionId: submission?.submissionId || null,
            topicId: submission?.topicId || null,
            opportunityName: submission?.opportunityName || null,
            from: submission?.from || null,
            to: submission?.to || null,
            promotion: submission?.promotion || null,
            san: submission?.san || null,
            attemptedSan: submission?.attemptedSan || null,
            chessLegal: submission?.chessLegal ?? null,
            resultStatus: submission?.resultStatus || null
          }))
          : [],
        engineAnalysis: session.engineAnalysis || null,
        scores: session.scores || null,
        scoresByPly: session.scoresByPly || null,
        turnKey: session.turnKey || null,
        currentOpportunity: session.currentOpportunity || null,
        decisionMove: session.decisionMove || null,
        decisionCandidate: session.decisionCandidate || null,
        decisionTurnKey: session.decisionTurnKey || null,
        decisionOriginalFen: session.decisionOriginalFen || null
      };
    }
  }
  return summary;
}

/** Archive directory rows intentionally omit moveHistory and scoresByPly. */
export function toAdminSavedGameSummary(uid, gameId, game = {}, fallbackUpdatedAt = 0, fallbackEmail = "", fallbackLabel = "") {
  const history = Array.isArray(game.moveHistory) ? game.moveHistory : Object.values(game.moveHistory || {});
  if (!game.fen || history.length === 0) return null;
  const email = game.email || fallbackEmail || "";
  const label = game.label || fallbackLabel || "";
  return {
    uid: String(uid || ""),
    gameId: String(gameId || "latest"),
    fen: game.fen,
    startingFen: game.startingFen || null,
    ...(game.trainingColor === "white" || game.trainingColor === "black" ? { trainingColor: game.trainingColor } : {}),
    finished: game.finished === true || game.status === "finished",
    status: game.status || (game.finished ? "finished" : "left"),
    result: game.result || null,
    roomId: game.roomId || null,
    moveCount: history.length,
    ...(email ? { email } : {}),
    ...(label ? { label } : {}),
    updatedAt: Number(game.updatedAt || fallbackUpdatedAt || 0)
  };
}

export function toAdminSavedGamesSummary(uid, board = {}) {
  const games = {};
  for (const [gameId, game] of Object.entries(board.savedPlayGames || {})) {
    const summary = toAdminSavedGameSummary(uid, gameId, game, board.updatedAt, board.email, board.label);
    if (summary) games[gameId] = summary;
  }
  const latest = board.savedPlay;
  if (latest) {
    const latestId = String(latest.gameId || "latest");
    if (!games[latestId]) {
      const summary = toAdminSavedGameSummary(uid, latestId, latest, board.updatedAt, board.email, board.label);
      if (summary) games[latestId] = summary;
    }
  }
  return games;
}
