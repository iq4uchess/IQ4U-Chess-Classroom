import { useEffect, useMemo, useRef, useState } from "react";
import { PLAY_TRAINING_LEVELS, PLAY_TRAINING_TOPICS } from "../../config/playTrainingTopics.js";
import { analyzePosition, validateSubmissionBatch } from "../../services/opportunityRuleEngine.js";
import { writeAdminSearchAccuracyMirror } from "../../services/playTrainingService.js";
import { assessSubmissionLegality } from "../../utils/opportunityRules/chessHelpers.js";
import TrainingScoreResult from "../shared/TrainingScoreResult.jsx";
import { decisionBelongsToTurn } from "../../utils/playTrainingSession.js";

const SEARCH_SCORE_EXCLUDED_TOPIC_IDS = new Set(["development", "pawn-spacing-advantage"]);
const MISSED_LIST_EXCLUDED_TOPIC_IDS = new Set(["pawn-spacing-advantage"]);

function opportunityId(opportunity, topicId) {
  return opportunity.opportunityId || opportunity.canonicalMoveKey
    || `${topicId || opportunity.topicId || "opportunity"}:${opportunity.from || ""}${opportunity.to || ""}${opportunity.promotion || ""}`;
}

function normalizeSan(san) {
  return String(san || "").trim().replace(/[+#?!]+$/, "");
}

function formatLiveEngineScore(score) {
  if (!score || !Number.isFinite(Number(score.value))) return "Waiting for score";
  const value = Number(score.value);
  if (score.type === "mate") return value > 0 ? `Mate in ${value}` : `Mated in ${Math.abs(value)}`;
  return `${value > 0 ? "+" : ""}${value} cp`;
}

function formatLiveEngineNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
}

function matchesOpportunity(opportunity, submission) {
  const candidates = Array.isArray(opportunity.acceptableMoves) && opportunity.acceptableMoves.length
    ? opportunity.acceptableMoves
    : [opportunity];
  const from = String(submission.from || "").trim().toLowerCase();
  const to = String(submission.to || "").trim().toLowerCase();
  const promotion = String(submission.promotion || "").trim().toLowerCase();
  const san = normalizeSan(submission.san);
  return candidates.some((candidate) => {
    const candidateFrom = String(candidate.from || "").trim().toLowerCase();
    const candidateTo = String(candidate.to || "").trim().toLowerCase();
    const candidatePromotion = String(candidate.promotion || "").trim().toLowerCase();
    const candidateSan = normalizeSan(candidate.san);
    return (from && to && candidateFrom === from && candidateTo === to && candidatePromotion === promotion)
      || (san && candidateSan === san);
  });
}

function matchesOpportunityForTopic(topicResult, submission) {
  const topicId = topicResult?.topicId || topicResult?.id;
  return !!topicId && submission?.topicId === topicId
    && (topicResult.opportunities || []).some((opportunity) => matchesOpportunity(opportunity, submission));
}

function suppressThreatsForCapturableTargets(analysis) {
  const topicResults = Array.isArray(analysis?.topics) ? analysis.topics : [];
  const captureTopics = topicResults.filter((topic) => ["capture", "capture-and-exchange"].includes(topic.topicId || topic.id));
  const capturableSquares = new Set(captureTopics
    .flatMap((topic) => (topic.opportunities || []).map((opportunity) => String(opportunity.to || "").toLowerCase()))
    .filter(Boolean));
  const captureMoveKeys = new Set(captureTopics.flatMap((topic) => (topic.opportunities || []).map((opportunity) =>
    `${String(opportunity.from || "").toLowerCase()}${String(opportunity.to || "").toLowerCase()}${String(opportunity.promotion || "").toLowerCase()}`
  )));
  if (!capturableSquares.size && !captureMoveKeys.size) return analysis;

  const nextTopics = topicResults.map((topic) => {
    if ((topic.topicId || topic.id) !== "threat") return topic;
    const opportunities = (topic.opportunities || []).flatMap((opportunity) => {
      const moveKey = `${String(opportunity.from || "").toLowerCase()}${String(opportunity.to || "").toLowerCase()}${String(opportunity.promotion || "").toLowerCase()}`;
      if (captureMoveKeys.has(moveKey)) return [];
      if (!Array.isArray(opportunity.targets) || opportunity.targets.length === 0) return [opportunity];
      const targets = opportunity.targets.filter((target) => !capturableSquares.has(String(target.square || "").toLowerCase()));
      if (!targets.length) return [];
      return [targets.length === opportunity.targets.length ? opportunity : { ...opportunity, targets }];
    });
    return { ...topic, opportunities, actualCount: opportunities.length };
  });

  const opportunitiesByTopic = Object.fromEntries(nextTopics.map((topic) => [topic.topicId || topic.id, topic]));
  const knownTopics = nextTopics.filter((topic) => topic.actualOpportunitiesKnown !== false && topic.actualCount != null);
  return {
    ...analysis,
    topics: nextTopics,
    opportunitiesByTopic,
    totalActualCount: knownTopics.reduce((count, topic) => count + (Number(topic.actualCount) || 0), 0),
    allActualOpportunitiesKnown: nextTopics.every((topic) => topic.actualOpportunitiesKnown !== false && topic.actualCount != null),
  };
}

const MAX_CONTINUATION_PLIES = 10;
const MAX_CANDIDATES = 5;
const ENGINE_MOVE_COLOR = "#16a34a";
const OPPONENT_MOVE_COLOR = "#dc2626";

function CandidateRow({ entry, showDetails }) {
  const evalText = entry.evalStr || "—";
  const isMate = entry.eval?.type === "mate";
  const evalColor = isMate
    ? "#b45309"
    : evalText.startsWith("+")
    ? "#15803d"
    : evalText.startsWith("-")
    ? "#dc2626"
    : "#0f172a";

  const pvMoves = (entry.pvSanLine || "").trim().split(/\s+/).filter(Boolean);
  const pvTokens = pvMoves.slice(0, MAX_CONTINUATION_PLIES);
  const hasMore = pvMoves.length > MAX_CONTINUATION_PLIES;

  const blackToMove = entry.sideToMove === "black";

  const moveRows = [];
  pvTokens.forEach((san, i) => {
    const isWhiteMove = blackToMove ? i % 2 === 1 : i % 2 === 0;
    const color = isWhiteMove ? ENGINE_MOVE_COLOR : OPPONENT_MOVE_COLOR;

    if (!blackToMove) {
      const moveNumber = Math.floor(i / 2) + 1;
      if (i % 2 === 0) {
        moveRows.push({ label: `${moveNumber}.`, white: san, whiteColor: color, black: null, blackColor: null });
      } else {
        const last = moveRows[moveRows.length - 1];
        last.black = san;
        last.blackColor = color;
      }
    } else if (i === 0) {
      moveRows.push({ label: "1...", white: null, whiteColor: null, black: san, blackColor: color });
    } else {
      const moveNumber = Math.floor((i - 1) / 2) + 2;
      if (i % 2 === 1) {
        moveRows.push({ label: `${moveNumber}.`, white: san, whiteColor: color, black: null, blackColor: null });
      } else {
        const last = moveRows[moveRows.length - 1];
        last.black = san;
        last.blackColor = color;
      }
    }
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        padding: "8px 10px",
        borderRadius: 10,
        background: "#f4f8ff",
        border: "1px solid #c7d8f3"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: "#2563eb", minWidth: 20 }}>{`#${entry.rank}`}</span>
          <span
            title="Engine candidate move"
            style={{ width: 7, height: 7, borderRadius: "50%", background: ENGINE_MOVE_COLOR, flexShrink: 0 }}
          />
          <span style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{entry.sanFirst || pvTokens[0] || "—"}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginLeft: "auto" }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: evalColor }}>{evalText}</span>
          <span
            data-multipv-depth
            title="Depth reported by the current Stockfish search"
            style={{ fontSize: 11, color: "#64748b" }}
          >{`Depth ${entry.depth ?? "—"}`}</span>
        </div>
      </div>
      {showDetails && moveRows.length > 0 ? (
        <div
          style={{
            marginLeft: 28,
            marginTop: 4,
            display: "flex",
            flexWrap: "wrap",
            gap: "2px 14px",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontSize: 12,
            color: "#475569",
            lineHeight: 1.7
          }}
        >
          {moveRows.map((row, idx) => (
            <span key={idx} style={{ display: "inline-flex", alignItems: "baseline", gap: 5, whiteSpace: "nowrap" }}>
              <span style={{ fontWeight: 700, color: "#64748b" }}>{row.label}</span>
              {row.white ? (
                <>
                  <span style={{ fontWeight: 600, color: row.whiteColor }}>{row.white}</span>
                  <span style={{ fontWeight: 600, color: row.blackColor || "#94a3b8" }}>{row.black || "—"}</span>
                </>
              ) : (
                <span style={{ fontWeight: 600, color: row.blackColor }}>{row.black}</span>
              )}
            </span>
          ))}
          {hasMore ? <span style={{ color: "#64748b" }}>...</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function EnginePanel({
  boardIndex,
  boardFen,
  statusDetails,
  busy,
  engineOn,
  multiPvEntries,
  trainingSessions = [],
  showMultiPv,
  onToggleEngine,
  onStopAnalysis,
  onAnalyze,
  onToggleShowMultiPv,
  onRemoveTrainingMove
}) {
  const [showStudentOpportunityMoves, setShowStudentOpportunityMoves] = useState(false);
  const [expandedLiveEngineAnalysisByUid, setExpandedLiveEngineAnalysisByUid] = useState({});
  const previousOpportunityAnalysisUidsRef = useRef(new Set());
  const activeOpportunityAnalysisUids = trainingSessions
    .filter(({ session }) => session?.enabled && session?.opportunityValidationEnabled)
    .map(({ uid }) => String(uid))
    .sort();
  const activeScoreSessionUids = trainingSessions
    .filter(({ session }) => session?.scores && (
      session.scores.decisionScoreMethod
      || Number.isFinite(session.scores.decisionMakingAccuracy)
      || session.scores.decisionStatus === "evaluating"
    ))
    .map(({ uid }) => String(uid))
    .sort();
  const activeOpportunityAnalysisKey = JSON.stringify([...new Set([...activeOpportunityAnalysisUids, ...activeScoreSessionUids])].sort());
  const candidates = multiPvEntries
    ? Object.values(multiPvEntries)
        .filter((entry) => entry && typeof entry.rank === "number")
        .sort((a, b) => a.rank - b.rank)
        .slice(0, MAX_CANDIDATES)
    : [];
  useEffect(() => {
    const activeUids = new Set(JSON.parse(activeOpportunityAnalysisKey));
    const hasNewlyEnabledAnalysis = [...activeUids].some((uid) => !previousOpportunityAnalysisUidsRef.current.has(uid));
    if (hasNewlyEnabledAnalysis) setShowStudentOpportunityMoves(true);
    previousOpportunityAnalysisUidsRef.current = activeUids;
  }, [activeOpportunityAnalysisKey]);
  const trainingAnalysisKey = JSON.stringify(trainingSessions.map(({ uid, session }) => ({
    uid,
    level: session.level,
    originalFen: session.originalFen,
    studentOpportunityDetectionEnabled: session.studentOpportunityDetectionEnabled,
    turnKey: session.turnKey,
    phase: session.phase,
    decisionCandidate: session.decisionCandidate || null,
    decisionMove: session.decisionMove || null,
    decisionTurnKey: session.decisionTurnKey || null,
    decisionOriginalFen: session.decisionOriginalFen || null,
    opportunities: session.opportunities || [],
    submissions: (session.submissions || []).map(({ submissionId, topicId, from, to, promotion, san, chessLegal }) => ({ submissionId, topicId, from, to, promotion, san, chessLegal })),
  })));
  const trainingScoresKey = JSON.stringify(trainingSessions.map(({ uid, session }) => ({
    uid,
    turnKey: session.turnKey,
    scores: session.scores || null,
    decisionTurnKey: session.decisionTurnKey || null,
    decisionCandidate: session.decisionCandidate || null,
    decisionMove: session.decisionMove || null,
  })));
  const detectedMissedByUid = useMemo(() => {
    const resultByUid = new Map();
    for (const { uid, session } of trainingSessions) {
      const analysisFen = session.originalFen || boardFen;
      if (!analysisFen) {
        resultByUid.set(uid, { available: false, missed: [], searchAccuracy: null, submissionStatuses: {} });
        continue;
      }
      const topicMap = new Map();
      for (const opportunity of session.opportunities || []) {
        if (opportunity?.id && !MISSED_LIST_EXCLUDED_TOPIC_IDS.has(opportunity.id)) topicMap.set(opportunity.id, { id: opportunity.id, label: opportunity.name || opportunity.id });
      }
      for (const submission of session.submissions || []) {
        if (submission?.topicId && !MISSED_LIST_EXCLUDED_TOPIC_IDS.has(submission.topicId) && !topicMap.has(submission.topicId)) {
          topicMap.set(submission.topicId, { id: submission.topicId, label: submission.opportunityName || submission.topicId });
        }
      }
      const levelTopicIds = PLAY_TRAINING_LEVELS[Number(session.level)]?.topicIds || [];
      for (const topicId of levelTopicIds.filter((id) => !MISSED_LIST_EXCLUDED_TOPIC_IDS.has(id))) {
        if (topicMap.has(topicId)) continue;
        const topic = PLAY_TRAINING_TOPICS[topicId] || { id: topicId };
        topicMap.set(topicId, { ...topic, label: topic.label || topic.name || topicId });
      }
      if (!topicMap.size) {
        resultByUid.set(uid, { available: false, missed: [], searchAccuracy: null, submissionStatuses: {} });
        continue;
      }
      try {
        const topicList = [...topicMap.values()];
        const positionSubmissions = Array.isArray(session.submissions) ? session.submissions : [];
        const analysis = suppressThreatsForCapturableTargets(analyzePosition({ fen: analysisFen, topics: topicList }));
        const batch = validateSubmissionBatch({
          fen: analysisFen,
          topics: topicList,
          submissions: positionSubmissions,
          analysis,
        });
        const topicResults = analysis?.topics || [];
        const scoredTopics = topicResults.filter((topicResult) => (
          !SEARCH_SCORE_EXCLUDED_TOPIC_IDS.has(topicResult.topicId || topicResult.id)
          && topicResult.actualOpportunitiesKnown !== false
          && topicResult.actualCount != null
        ));
        const actualOpportunityCount = scoredTopics.reduce((count, topicResult) => count + (Number(topicResult.actualCount) || 0), 0);
        const actualOpportunityIds = new Set(scoredTopics.flatMap((topicResult) => (topicResult.opportunities || [])
          .map((opportunity) => opportunityId(opportunity, topicResult.topicId || topicResult.id))));
        const foundOpportunityIds = new Set();
        const coveredOpportunityIds = new Set();
        const submissionStatuses = {};
        const resultBySubmissionId = new Map((batch.results || []).map((result) => [result.submission?.submissionId, result]));
        const analyzeAllTopicsForSubmission = session.studentOpportunityDetectionEnabled === false;
        for (const submission of positionSubmissions) {
          const result = resultBySubmissionId.get(submission.submissionId);
          const matchingTopics = (analyzeAllTopicsForSubmission ? topicResults : topicResults.filter((topicResult) => (
            (topicResult.topicId || topicResult.id) === submission.topicId
          ))).flatMap((topicResult) => (topicResult.opportunities || []).map((opportunity) => ({
            opportunity,
            id: opportunityId(opportunity, topicResult.topicId || topicResult.id),
            topicId: topicResult.topicId || topicResult.id,
            topicName: topicResult.opportunityName || topicResult.label || topicResult.topicId || topicResult.id,
          }))).filter(({ opportunity }) => matchesOpportunity(opportunity, submission));
          for (const matched of matchingTopics) {
            coveredOpportunityIds.add(matched.id);
            if (actualOpportunityIds.has(matched.id)) foundOpportunityIds.add(matched.id);
          }
          const legality = assessSubmissionLegality(analysisFen, submission);
          const studentLegal = legality.chessLegal;
          const matched = matchingTopics.find(({ id }) => actualOpportunityIds.has(id)) || matchingTopics[0] || null;
          const status = studentLegal === false
            ? "illegal"
            : matched ? "correct" : (result?.status || (studentLegal === true ? "wrong" : "unknown"));
          if (submission.submissionId) submissionStatuses[submission.submissionId] = {
            status,
            matchedOpportunityId: matched?.id || (analyzeAllTopicsForSubmission ? null : result?.matchedOpportunityId || null),
            opportunityName: matched?.topicName || null,
          };
        }
        let randomWrongAttempts = 0;
        let illegalAttempts = 0;
        for (const result of batch.results || []) {
          const submission = result.submission || {};
          if (!analyzeAllTopicsForSubmission && SEARCH_SCORE_EXCLUDED_TOPIC_IDS.has(submission.topicId || result.topicId)) continue;
          const matchedById = result.matchedOpportunityId && actualOpportunityIds.has(result.matchedOpportunityId);
          const matchedByMove = analyzeAllTopicsForSubmission
            ? scoredTopics.some((topicResult) => (topicResult.opportunities || []).some((opportunity) => matchesOpportunity(opportunity, submission)))
            : scoredTopics.some((topicResult) => matchesOpportunityForTopic(topicResult, submission));
          if (matchedById || matchedByMove) continue;
          // Re-check against the exact position captured when Play recorded the
          // move. Saved legality may be stale or absent in older live sessions.
          const legality = assessSubmissionLegality(analysisFen, submission);
          const submittedLegality = legality.chessLegal;
          if (submittedLegality === false || (submittedLegality == null && result.penalty?.bucket === "illegal")) illegalAttempts += 1;
          else if (submittedLegality === true || result.penalty?.bucket === "randomWrong") randomWrongAttempts += 1;
        }
        const searchAccuracy = actualOpportunityCount > 0
          ? {
            available: true,
            accuracy: Math.max(0, Math.round(((foundOpportunityIds.size - randomWrongAttempts - (illegalAttempts * 2)) / actualOpportunityCount) * 1000) / 10),
            uniqueCorrectFound: foundOpportunityIds.size,
            actualOpportunityCount,
            randomWrongAttempts,
            illegalAttempts,
            weightedAttemptCount: randomWrongAttempts + (illegalAttempts * 2),
          }
          : { available: false, accuracy: null, uniqueCorrectFound: 0, actualOpportunityCount, randomWrongAttempts, illegalAttempts, unavailableReason: "no-opportunities" };
        const missed = topicResults.filter((topicResult) => !MISSED_LIST_EXCLUDED_TOPIC_IDS.has(topicResult.topicId || topicResult.id)).flatMap((topicResult) => (topicResult.opportunities || [])
          .filter((opportunity) => {
            const topicId = opportunity.topicId || topicResult.topicId || topicResult.id;
            return !coveredOpportunityIds.has(opportunityId(opportunity, topicId));
          })
          .map((opportunity) => ({
            ...opportunity,
            topicId: opportunity.topicId || topicResult.topicId,
            topicLabel: topicResult.label || topicResult.opportunityName || topicResult.topicId,
            opportunityName: topicResult.opportunityName || topicResult.label || topicResult.topicId || "Opportunity",
          })));
        resultByUid.set(uid, { available: !!analysis?.ok, missed, searchAccuracy, submissionStatuses });
      } catch (error) {
        console.error("[admin] opportunity detection failed", error?.message || error);
        resultByUid.set(uid, { available: false, missed: [], searchAccuracy: null, submissionStatuses: {} });
      }
    }
    return resultByUid;
  }, [boardFen, trainingAnalysisKey]);

  useEffect(() => {
    for (const { uid, session } of trainingSessions) {
      if (!session?.turnKey || !session?.scores) continue;
      const decision = session.scores;
      const decisionMove = session.decisionMove || session.decisionCandidate;
      writeAdminSearchAccuracyMirror({
        uid,
        score: {
          turnKey: session.turnKey,
          originalFen: session.originalFen || null,
          searchAccuracy: decision.searchAccuracy || null,
          decisionTurnKey: session.decisionTurnKey || (decisionMove ? session.turnKey : null),
          decisionMoveUci: decisionMove?.from && decisionMove?.to
            ? `${decisionMove.from}${decisionMove.to}${decisionMove.promotion || ""}`
            : null,
          decisionMakingAccuracy: decision.decisionMakingAccuracy ?? null,
          decisionScoreMethod: decision.decisionScoreMethod ?? null,
          cpl: decision.cpl ?? null,
          topMoveCpl: decision.topMoveCpl ?? null,
          studentMoveCpl: decision.studentMoveCpl ?? null,
          bestMoveUci: decision.bestMoveUci ?? null,
          studentMoveUci: decision.studentMoveUci ?? null,
          bestMoveSan: decision.bestMoveSan ?? null,
          studentMoveSan: decision.studentMoveSan ?? null,
          qualityTag: decision.qualityTag ?? null,
          qualityTagStatus: decision.qualityTagStatus ?? null,
          qualityTagError: decision.qualityTagError ?? null,
          engineLossCp: decision.engineLossCp ?? null,
          qualityBestEvalCp: decision.qualityBestEvalCp ?? null,
          qualityStudentEvalCp: decision.qualityStudentEvalCp ?? null,
          qualityBestRawScore: decision.qualityBestRawScore ?? null,
          qualityStudentRawScore: decision.qualityStudentRawScore ?? null,
          qualityBestDepth: decision.qualityBestDepth ?? null,
          qualityStudentDepth: decision.qualityStudentDepth ?? null,
          qualitySearchDepthLimit: decision.qualitySearchDepthLimit ?? null,
          qualitySearchMode: decision.qualitySearchMode ?? null,
          sharedAnalysis: decision.sharedAnalysis ?? null,
          consistencyError: decision.consistencyError ?? null,
          mateComparison: decision.mateComparison ?? null,
          winPercentBefore: decision.winPercentBefore ?? null,
          winPercentAfter: decision.winPercentAfter ?? null,
          winPercentLoss: decision.winPercentLoss ?? null,
          rawAccuracyBeforeClamping: decision.rawAccuracyBeforeClamping ?? null,
          beforeEvalCp: decision.beforeEvalCp ?? null,
          afterEvalCp: decision.afterEvalCp ?? null,
          bestEvaluationDepth: decision.bestEvaluationDepth ?? null,
          playedEvaluationDepth: decision.playedEvaluationDepth ?? null,
          bestEvaluationPerspective: decision.bestEvaluationPerspective ?? null,
          playedEvaluationPerspective: decision.playedEvaluationPerspective ?? null,
          searchLimit: decision.searchLimit ?? null,
          bestEvaluationSource: decision.bestEvaluationSource ?? null,
          bestSearchDepthLimit: decision.bestSearchDepthLimit ?? null,
          playedSearchDepthLimit: decision.playedSearchDepthLimit ?? null,
          legalMoveCount: decision.legalMoveCount ?? null,
          decisionDepth: decision.decisionDepth ?? null,
          cplDifference: decision.cplDifference ?? null,
          decisionStatus: decision.decisionStatus || null,
          decisionError: decision.decisionError || null,
          updatedAt: Date.now(),
        },
      }).catch((error) => {
        console.error("[admin] Search Accuracy mirror write failed", error?.code || error?.message || error);
      });
    }
  }, [trainingScoresKey]);

  return (
    <div style={{ width: "100%", marginTop: 10 }}>
      <div className="engine-panel" style={{ borderRadius: 12, boxShadow: "0 2px 10px rgba(0,0,0,0.08)", padding: 12, background: "#fbfcff" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
            <strong style={{ fontSize: 15 }}>Engine</strong>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: 999, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", background: statusDetails.bg, color: statusDetails.color }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: statusDetails.color }} />
              {statusDetails.label}
            </span>
            {busy ? <span aria-label="Loading" style={{ display: "inline-flex", width: 14, height: 14, border: "2px solid #dbeafe", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 1s linear infinite" }} /> : null}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={onToggleEngine} style={{ padding: "6px 10px", borderRadius: 8 }}>{engineOn ? "Engine ON" : "Engine OFF"}</button>
            <button onClick={onStopAnalysis} disabled={!engineOn || !busy} style={{ padding: "6px 10px", borderRadius: 8 }}>Stop</button>
            <button onClick={onAnalyze} disabled={!engineOn || busy} title="Run the engine analysis again for this position" style={{ padding: "6px 10px", borderRadius: 8 }}>Refresh Engine</button>
          </div>
        </div>

        {statusDetails.message ? (
          <div role="alert" style={{ marginTop: 10, borderRadius: 8, padding: "8px 10px", color: statusDetails.color, background: statusDetails.bg, fontSize: 12 }}>
            {statusDetails.message}
          </div>
        ) : null}

        {engineOn ? <div style={{ marginTop: 10, borderTop: "1px solid #e7edf7", paddingTop: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ fontSize: 12, color: "#475569", fontWeight: 700, letterSpacing: "0.02em" }}>Analysis Results</div>
            <button onClick={onToggleShowMultiPv} style={{ padding: "4px 8px", borderRadius: 8, fontSize: 12 }}>{showMultiPv ? "Hide details" : "Show details"}</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {candidates.length === 0 ? (
              <div style={{ padding: "10px 12px", borderRadius: 10, border: "1px dashed #dce7f7", background: "#f8fafc", color: "#64748b", fontSize: 13 }}>
                Waiting for analysis...
              </div>
            ) : (
              candidates.map((entry) => (
                <CandidateRow key={entry.rank} entry={entry} showDetails={showMultiPv} />
              ))
            )}
          </div>
        </div> : null}
        {trainingSessions.length > 0 && (
          <section style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #e7edf7", width: "100%" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: showStudentOpportunityMoves ? 8 : 0 }}>
              <strong style={{ fontSize: 12, color: "#475569" }}>Student Opportunity Moves</strong>
              <button
                type="button"
                onClick={() => setShowStudentOpportunityMoves((visible) => !visible)}
                aria-expanded={showStudentOpportunityMoves}
                aria-label={showStudentOpportunityMoves ? "Collapse student opportunity moves" : "Expand student opportunity moves"}
                title={showStudentOpportunityMoves ? "Show less" : "Expand"}
                style={{ display: "inline-flex", width: 28, height: 28, alignItems: "center", justifyContent: "center", padding: 0, border: "1px solid #d7dee7", borderRadius: 6, background: "#fff", color: "#344054", fontSize: 17, lineHeight: 1, cursor: "pointer" }}
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {showStudentOpportunityMoves ? <path d="m3.5 10 4.5-4 4.5 4" /> : <path d="m3.5 6 4.5 4 4.5-4" />}
                </svg>
              </button>
            </div>
            {showStudentOpportunityMoves && (
              <div>
              {trainingSessions.map(({ uid, studentName, session }) => {
                const detection = detectedMissedByUid.get(uid) || { available: false, missed: [] };
                const submissions = Array.isArray(session.submissions) ? session.submissions : [];
                const missed = detection.missed;
                const decisionBelongs = decisionBelongsToTurn({ turnKey: session.turnKey, decisionTurnKey: session.decisionTurnKey });
                const decision = (decisionBelongs ? session.decisionMove : null) || session.decisionCandidate || null;
                const studentScores = session.scores || {};
                const liveEngineAnalysis = session.engineAnalysis?.turnKey === session.turnKey ? session.engineAnalysis : null;
                const hasCurrentDecisionScore = decisionBelongs && ["cpl-exp-v1", "win-probability-v1"].includes(studentScores.decisionScoreMethod);
                // Play computes the scores locally and mirrors them with its
                // training session; Admin displays that same result.
                const scores = {
                  showAll: true,
                  searchAccuracy: session.studentOpportunityDetectionEnabled === false
                    ? detection.searchAccuracy
                    : (studentScores.searchAccuracy || detection.searchAccuracy),
                  decisionMakingAccuracy: hasCurrentDecisionScore ? studentScores.decisionMakingAccuracy : null,
                  winningAccuracyCpl: hasCurrentDecisionScore ? studentScores.winningAccuracyCpl : null,
                  winningAccuracyBestRawScore: hasCurrentDecisionScore ? studentScores.winningAccuracyBestRawScore : null,
                  winningAccuracyStudentRawScore: hasCurrentDecisionScore ? studentScores.winningAccuracyStudentRawScore : null,
                  winningAccuracyStatus: hasCurrentDecisionScore ? studentScores.winningAccuracyStatus : null,
                  requestedDepth: hasCurrentDecisionScore ? studentScores.requestedDepth : null,
                  bestCompletedDepth: hasCurrentDecisionScore ? studentScores.bestCompletedDepth : null,
                  bestReportedDepth: hasCurrentDecisionScore ? studentScores.bestReportedDepth : null,
                  studentCompletedDepth: hasCurrentDecisionScore ? studentScores.studentCompletedDepth : null,
                  studentReportedDepth: hasCurrentDecisionScore ? studentScores.studentReportedDepth : null,
                  cpl: hasCurrentDecisionScore ? studentScores.cpl : null,
                  topMoveCpl: hasCurrentDecisionScore ? studentScores.topMoveCpl : null,
                  studentMoveCpl: hasCurrentDecisionScore ? studentScores.studentMoveCpl : null,
                  bestMoveSan: hasCurrentDecisionScore ? studentScores.bestMoveSan : null,
                  studentMoveSan: hasCurrentDecisionScore ? studentScores.studentMoveSan : null,
                  qualityTag: hasCurrentDecisionScore ? studentScores.qualityTag : null,
                  qualityTagStatus: hasCurrentDecisionScore ? studentScores.qualityTagStatus : null,
                  qualityTagError: hasCurrentDecisionScore ? studentScores.qualityTagError : null,
                  qualityPending: studentScores.decisionStatus === "evaluating",
                  engineLossCp: hasCurrentDecisionScore ? studentScores.engineLossCp : null,
                  qualityBestEvalCp: hasCurrentDecisionScore ? studentScores.qualityBestEvalCp : null,
                  qualityStudentEvalCp: hasCurrentDecisionScore ? studentScores.qualityStudentEvalCp : null,
                  qualityBestRawScore: hasCurrentDecisionScore ? studentScores.qualityBestRawScore : null,
                  qualityStudentRawScore: hasCurrentDecisionScore ? studentScores.qualityStudentRawScore : null,
                  qualityBestDepth: hasCurrentDecisionScore ? studentScores.qualityBestDepth : null,
                  qualityStudentDepth: hasCurrentDecisionScore ? studentScores.qualityStudentDepth : null,
                  qualitySearchDepthLimit: hasCurrentDecisionScore ? studentScores.qualitySearchDepthLimit : null,
                  qualitySearchMode: hasCurrentDecisionScore ? studentScores.qualitySearchMode : null,
                  sharedAnalysis: hasCurrentDecisionScore ? studentScores.sharedAnalysis : null,
                  consistencyError: hasCurrentDecisionScore ? studentScores.consistencyError : null,
                  mateComparison: hasCurrentDecisionScore ? studentScores.mateComparison : null,
                  studentMoveUci: hasCurrentDecisionScore ? studentScores.studentMoveUci : null,
                  winPercentBefore: hasCurrentDecisionScore ? studentScores.winPercentBefore : null,
                  winPercentAfter: hasCurrentDecisionScore ? studentScores.winPercentAfter : null,
                  winPercentLoss: hasCurrentDecisionScore ? studentScores.winPercentLoss : null,
                  rawAccuracyBeforeClamping: hasCurrentDecisionScore ? studentScores.rawAccuracyBeforeClamping : null,
                  beforeEvalCp: hasCurrentDecisionScore ? studentScores.beforeEvalCp : null,
                  afterEvalCp: hasCurrentDecisionScore ? studentScores.afterEvalCp : null,
                  bestEvaluationDepth: hasCurrentDecisionScore ? studentScores.bestEvaluationDepth : null,
                  playedEvaluationDepth: hasCurrentDecisionScore ? studentScores.playedEvaluationDepth : null,
                  bestEvaluationPerspective: hasCurrentDecisionScore ? studentScores.bestEvaluationPerspective : null,
                  playedEvaluationPerspective: hasCurrentDecisionScore ? studentScores.playedEvaluationPerspective : null,
                  searchLimit: hasCurrentDecisionScore ? studentScores.searchLimit : null,
                  bestEvaluationSource: hasCurrentDecisionScore ? studentScores.bestEvaluationSource : null,
                  bestSearchDepthLimit: hasCurrentDecisionScore ? studentScores.bestSearchDepthLimit : null,
                  playedSearchDepthLimit: hasCurrentDecisionScore ? studentScores.playedSearchDepthLimit : null,
                  legalMoveCount: studentScores.legalMoveCount,
                  cplDifference: studentScores.cplDifference,
                  decisionDepth: hasCurrentDecisionScore ? studentScores.decisionDepth : null,
                  decisionStatus: hasCurrentDecisionScore ? studentScores.decisionStatus : null,
                  decisionError: hasCurrentDecisionScore ? studentScores.decisionError : null,
                  decisionPending: studentScores.decisionStatus === "evaluating",
                  cplPending: studentScores.decisionStatus === "evaluating",
                };
                const hasScores = scores.showAll
                  || scores.searchAccuracy?.available
                  || Number.isFinite(scores.decisionMakingAccuracy);
                const moveText = (move) => move?.san || move?.attemptedSan || `${move?.from || "?"}-${move?.to || "?"}`;
                const savedMaterialText = (opportunity) => {
                  if (!opportunity?.dangerSquare) return "";
                  const pieceNames = { p: "Pawn", n: "Knight", b: "Bishop", r: "Rook", q: "Queen" };
                  const pieceName = pieceNames[String(opportunity.dangerPiece || "").toLowerCase()] || "piece";
                  return `saves ${opportunity.dangerSquare} ${pieceName}`;
                };
                const opportunityTypeLabel = (opportunity) => ({
                  "safe-square": "Safe square",
                  capture: "Capture",
                  block: "Block",
                  defense: "Defense",
                })[opportunity?.category] || opportunity?.opportunityName || opportunity?.topicLabel || "Opportunity";
                const currentTopicName = session.currentOpportunity?.name
                  || submissions[submissions.length - 1]?.opportunityName
                  || null;
                const phaseLabel = ({
                  search: "Search",
                  "search-results": "Review",
                  decision: "Decision Making",
                  evaluating: "Decision Making · Evaluating",
                  "dm-recovery": "Decision Making · Recovery",
                  complete: "Completed",
                  disqualified: "Disqualified",
                })[session.phase] || session.stageLabel || "Training";
                const studentStatusLabel = currentTopicName
                  ? `${phaseLabel} · ${currentTopicName}`
                  : phaseLabel;
                const selectedSubmission = submissions.find((submission) => (
                  (decision?.submissionId && submission.submissionId === decision.submissionId)
                  || (decision?.from && decision?.to
                    && submission.from === decision.from
                    && submission.to === decision.to
                    && String(submission.promotion || "") === String(decision.promotion || ""))
                ));
                return (
                  <div key={uid} style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>{studentName}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#475569", background: "#f1f5f9", borderRadius: 999, padding: "3px 8px" }}>
                        {studentStatusLabel}
                      </span>
                    </div>
                    {liveEngineAnalysis ? (
                      <section aria-label={`${studentName} live Stockfish analysis`} style={{ display: "flex", alignItems: "center", gap: "4px 12px", flexWrap: "wrap", margin: "0 0 8px", padding: "6px 10px", border: "1px solid #bfdbfe", borderRadius: 8, background: "#eff6ff", color: "#123b75", fontSize: 12 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontWeight: 700 }}>
                          <span>Stockfish analysis · {liveEngineAnalysis.stage === "root" ? "Student-turn position" : liveEngineAnalysis.stage}</span>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                            <span>{liveEngineAnalysis.status === "searching" ? "Searching" : liveEngineAnalysis.status === "complete" ? "Complete" : "Unavailable"}</span>
                            <button
                              type="button"
                              onClick={() => setExpandedLiveEngineAnalysisByUid((current) => ({ ...current, [uid]: !current[uid] }))}
                              aria-expanded={!!expandedLiveEngineAnalysisByUid[uid]}
                              aria-label={expandedLiveEngineAnalysisByUid[uid] ? `Show less Stockfish analysis for ${studentName}` : `Show more Stockfish analysis for ${studentName}`}
                              style={{ border: 0, padding: "2px 4px", background: "transparent", color: "#1d4ed8", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                            >{expandedLiveEngineAnalysisByUid[uid] ? "Show less" : "Show more"}</button>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                          <span>Depth {formatLiveEngineNumber(liveEngineAnalysis.depth)}/{liveEngineAnalysis.depthLimit || 18}</span>
                          <span>Eval {formatLiveEngineScore(liveEngineAnalysis.score)} (student POV)</span>
                        </div>
                        {expandedLiveEngineAnalysisByUid[uid] ? (
                          <>
                            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                              {liveEngineAnalysis.seldepth != null ? <span>SelDepth {formatLiveEngineNumber(liveEngineAnalysis.seldepth)}</span> : null}
                              {liveEngineAnalysis.nodes != null ? <span>Nodes {formatLiveEngineNumber(liveEngineAnalysis.nodes)}</span> : null}
                              {liveEngineAnalysis.nps != null ? <span>NPS {formatLiveEngineNumber(liveEngineAnalysis.nps)}</span> : null}
                              {liveEngineAnalysis.timeMs != null ? <span>Engine time {(Number(liveEngineAnalysis.timeMs) / 1000).toFixed(1)} s</span> : null}
                              {liveEngineAnalysis.hashfull != null ? <span>Hash {formatLiveEngineNumber(liveEngineAnalysis.hashfull)}/1000</span> : null}
                            </div>
                            {liveEngineAnalysis.searchMoves?.length ? <div><strong>Restricted move:</strong> {liveEngineAnalysis.searchMoves.join(", ")}</div> : null}
                            {liveEngineAnalysis.pv?.length ? <div style={{ flex: "1 1 100%", overflowWrap: "anywhere" }}><strong>PV (UCI):</strong> {liveEngineAnalysis.pv.join(" ")}</div> : null}
                            {liveEngineAnalysis.error ? <div style={{ color: "#b91c1c" }}>Engine status: {liveEngineAnalysis.error}</div> : null}
                          </>
                        ) : null}
                      </section>
                    ) : null}
                    <div className={`admin-training-columns${hasScores ? " has-scores" : ""}`}>
                      <section className="admin-training-column" aria-label={`${studentName} submitted moves`}>
                        <h5>Student</h5>
                        {selectedSubmission ? (
                          <div className="admin-training-selected-note">Chosen move: <strong>{moveText(decision)}</strong></div>
                        ) : null}
                        <div className="admin-training-list">
                          {submissions.length ? submissions.map((submission, index) => {
                            const isSelected = !!selectedSubmission && submission.submissionId === selectedSubmission.submissionId;
                            const disabled = ["evaluating", "complete", "disqualified"].includes(session.phase);
                            const opportunityResult = detection.available
                              ? (detection.submissionStatuses?.[submission.submissionId] || null)
                              : null;
                            const opportunityStatusLabel = opportunityResult?.status === "correct"
                              ? "Correct"
                              : opportunityResult?.status === "wrong"
                                ? "Incorrect"
                                : opportunityResult?.status === "illegal"
                                  ? "Illegal"
                                  : null;
                            const opportunityLabel = session.studentOpportunityDetectionEnabled === false
                              ? (opportunityResult?.status === "correct" ? opportunityResult.opportunityName || "Opportunity" : "Student move")
                              : (submission.opportunityName || "Opportunity");
                            return (
                              <div
                                key={submission.submissionId || `${submission.topicId || "opportunity"}-${index}`}
                                className={`admin-training-move${isSelected ? " admin-training-selected" : ""}`}
                              >
                                <span className="admin-training-index">{index + 1}.</span>
                                <strong className="admin-training-opportunity">{opportunityLabel}</strong>
                                <span className="admin-training-san">{moveText(submission)}</span>
                                {opportunityStatusLabel ? <span className={`admin-training-opportunity-status is-${opportunityResult.status}`} style={{ color: opportunityResult.status === "correct" ? "#15803d" : opportunityResult.status === "illegal" ? "#b91c1c" : "#b45309", fontSize: 11, fontWeight: 700 }}>{opportunityStatusLabel}</span> : null}
                                {isSelected ? <span className="admin-training-choice-label">Chosen</span> : null}
                                {submission.submissionId ? (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${submission.opportunityName || "opportunity"} move`}
                                    title="Remove this submitted move"
                                    disabled={disabled}
                                    onClick={() => onRemoveTrainingMove?.({ uid, gameId: session.gameId, turnKey: session.turnKey, submissionId: submission.submissionId })}
                                    style={{ border: 0, background: "transparent", color: "#dc2626", fontSize: 20, fontWeight: 800, lineHeight: 1, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, padding: "0 3px" }}
                                  >×</button>
                                ) : null}
                              </div>
                            );
                          }) : <div className="admin-training-empty">No submitted moves yet.</div>}
                        </div>
                      </section>
                      <section className="admin-training-column" aria-label={`${studentName} missed opportunities`}>
                        <h5>Missed</h5>
                        <div className="admin-training-list">
                          {missed.length ? missed.map((opportunity, index) => (
                            <div className="admin-training-move admin-training-missed" key={opportunity.opportunityId || `${opportunity.topicId || "opportunity"}-${opportunity.from || index}-${opportunity.to || index}`}>
                              <span className="admin-training-index">{index + 1}.</span>
                              <strong className="admin-training-san">{moveText(opportunity)}</strong>
                              <span className="admin-training-opportunity">
                                {opportunity.category ? `${opportunityTypeLabel(opportunity)} · ${opportunity.opportunityName || opportunity.topicLabel || "Material in Danger"}` : opportunity.opportunityName || opportunity.topicLabel || "Opportunity"}
                              </span>
                              {savedMaterialText(opportunity) ? <span className="admin-training-save-detail">{savedMaterialText(opportunity)}</span> : null}
                            </div>
                          )) : (
                            <div className={`admin-training-empty${detection.available ? " is-clear" : " is-pending"}`}>
                              {detection.available ? "No missed opportunities detected." : "Waiting for opportunity analysis."}
                            </div>
                          )}
                        </div>
                      </section>
                      {hasScores ? (
                        <section className="admin-training-column" aria-label={`${studentName} scores`}>
                          <h5>Scores</h5>
                          <TrainingScoreResult title="Latest Result" scores={scores} accuracyLabel="Accuracy" />
                        </section>
                      ) : null}
                    </div>
                    {decision && !selectedSubmission ? (
                      <div className="admin-training-decision-fallback">
                        <span>Student decision</span><strong>{decision.opportunityName || "Opportunity"}: {moveText(decision)}</strong>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export default EnginePanel;
