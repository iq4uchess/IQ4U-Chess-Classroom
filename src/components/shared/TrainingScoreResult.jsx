function formatPercent(value) {
  return Number(value).toFixed(1);
}

function formatWinPercent(value) {
  return Number(value).toFixed(2);
}

function formatCp(cp) {
  if (!Number.isFinite(cp)) return String.fromCodePoint(0x2014);
  const value = Number.isInteger(cp) ? String(cp) : Number(cp).toFixed(2);
  return `${cp > 0 ? "+" : ""}${value} cp`;
}

function formatPerspective(color) {
  if (color !== "white" && color !== "black") return String.fromCodePoint(0x2014);
  return `Student POV (${color[0].toUpperCase()}${color.slice(1)})`;
}

function formatRawEvaluation(rawScore) {
  if (rawScore?.type === "mate" && Number.isFinite(rawScore.value)) {
    const moves = Math.abs(Number(rawScore.value));
    return rawScore.value > 0
      ? `Mate for student in ${moves}`
      : `Mate for opponent in ${moves}`;
  }
  return rawScore?.type === "cp" ? formatCp(Number(rawScore.value)) : String.fromCodePoint(0x2014);
}

function qualityStyle(tag) {
  if (["Best", "Forced", "Excellent", "Good"].includes(tag)) {
    return { color: "#166534", background: "#dcfce7" };
  }
  if (tag === "Inaccuracy") return { color: "#92400e", background: "#fef3c7" };
  return { color: "#b91c1c", background: "#fee2e2" };
}

function hasScore(scores = {}) {
  return !!scores.showAll
    || !!scores.searchAccuracy?.available
    || Number.isFinite(scores.decisionMakingAccuracy)
    || !!scores.qualityTag
    || !!scores.decisionPending;
}

function QualityTag({ tag, prominent = false }) {
  if (!tag) return null;
  return (
    <span style={{ display: "inline-block", padding: prominent ? "7px 15px" : "3px 9px", borderRadius: 999, fontSize: prominent ? 16 : 11, fontWeight: 800, ...qualityStyle(tag) }}>
      {tag}
    </span>
  );
}

function EvaluationRow({ label, value }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, padding: "8px 0", borderTop: "1px solid #e5e7eb", fontSize: 13 }}>
      <span>{label}</span>
      <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

export default function TrainingScoreResult({ scores, title = "Latest Result", showEngineDetails = true, accuracyLabel = "Winning Accuracy" }) {
  if (!hasScore(scores)) return null;
  const qualityTone = scores.qualityTag ? qualityStyle(scores.qualityTag) : { color: "#475569", background: "#f1f5f9" };
  const winningAccuracy = Number.isFinite(scores.decisionMakingAccuracy)
    ? `${formatPercent(scores.decisionMakingAccuracy)}%`
    : scores.decisionPending ? <>Calculating{String.fromCodePoint(0x2026)}</>
      : scores.decisionStatus && scores.decisionStatus !== "ok" ? "Unavailable" : String.fromCodePoint(0x2014);

  return (
    <aside
      aria-label={title}
      data-testid="training-score-result"
      style={{
        boxSizing: "border-box",
        width: "100%",
        maxWidth: "none",
        minWidth: 0,
        border: "1px solid #bfdbfe",
        borderRadius: 10,
        background: "#eff6ff",
        color: "#123b75",
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>{title}</div>
      {scores.searchAccuracy?.available || scores.showAll ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", columnGap: 8, rowGap: 3, padding: "7px 0", borderBottom: "1px solid #dbeafe", lineHeight: 1.4, fontSize: 13 }}>
          <strong>Search Accuracy</strong>
          <strong>{Number.isFinite(scores.searchAccuracy?.accuracy) ? `${formatPercent(scores.searchAccuracy.accuracy)}%` : String.fromCodePoint(0x2014)}</strong>
          {Number.isFinite(scores.searchAccuracy?.uniqueCorrectFound) ? (
            <span style={{ gridColumn: "1 / -1", color: "#315782", fontSize: 11 }}>
              Found {scores.searchAccuracy.uniqueCorrectFound}/{Number.isFinite(scores.searchAccuracy.actualOpportunityCount) ? scores.searchAccuracy.actualOpportunityCount : String.fromCodePoint(0x2014)}
              {` `}{String.fromCodePoint(0x00b7)}{` `}Wrong {Number(scores.searchAccuracy.randomWrongAttempts) || 0}
              {` `}{String.fromCodePoint(0x00b7)}{` `}Illegal {Number(scores.searchAccuracy.illegalAttempts) || 0}
            </span>
          ) : null}
        </div>
      ) : null}

      {Number.isFinite(scores.decisionMakingAccuracy) || scores.showAll || scores.decisionPending || scores.qualityTag ? (
        showEngineDetails ? (
          <section aria-label="Move assessment" style={{ marginTop: 10, padding: "14px 12px 4px", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#111827" }}>
            <div style={{ fontWeight: 600, marginBottom: 18 }}>
              Move Assessment{scores.studentMoveSan ? ` - ${scores.studentMoveSan}` : ""}
            </div>
            <div style={{ display: "grid", justifyItems: "center", gap: 7, paddingBottom: 12, textAlign: "center" }}>
              <strong style={{ color: "#1d4ed8", fontSize: 23, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                {winningAccuracy}
              </strong>
              <strong style={{ fontSize: 14 }}>{accuracyLabel}</strong>
            </div>
            <div style={{ display: "grid", justifyItems: "center", gap: 8, margin: "0 0 12px", padding: "13px 10px", border: `2px solid ${qualityTone.color}66`, borderRadius: 11, background: qualityTone.background, textAlign: "center" }}>
              <strong style={{ color: "#111827", fontSize: 14 }}>Decision Making Quality</strong>
              {scores.qualityTag ? <QualityTag tag={scores.qualityTag} prominent /> : <strong style={{ color: "#4b5563" }}>{scores.qualityPending || scores.decisionPending ? "Calculating…" : "Unavailable"}</strong>}
            </div>
            <EvaluationRow label="Best Move" value={scores.bestMoveSan || "—"} />
            <details data-testid="move-assessment-details" style={{ marginTop: 10, borderTop: "1px solid #e5e7eb", paddingTop: 9 }}>
              <summary style={{ cursor: "pointer", color: "#1d4ed8", fontSize: 12, fontWeight: 700, userSelect: "none" }}>Show analysis details</summary>
              <div style={{ marginTop: 8 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, padding: "8px 0", borderTop: "1px solid #e5e7eb", fontSize: 13, fontWeight: 700 }}>
                  <span>Evaluation</span><span>Value</span>
                </div>
                <EvaluationRow label="Student Move" value={scores.studentMoveSan || "—"} />
                <EvaluationRow label="Best Move UCI" value={scores.sharedAnalysis?.bestMoveUci || "—"} />
                <EvaluationRow label="Student Move UCI" value={scores.sharedAnalysis?.studentMoveUci || scores.studentMoveUci || "—"} />
                <EvaluationRow label="Best Evaluation (shared quality/CPL input)" value={formatRawEvaluation(scores.winningAccuracyBestRawScore)} />
                <EvaluationRow label="Student Evaluation (shared quality/CPL input)" value={formatRawEvaluation(scores.winningAccuracyStudentRawScore)} />
                <EvaluationRow label="Best Principal Variation" value={Array.isArray(scores.sharedAnalysis?.bestPv) && scores.sharedAnalysis.bestPv.length ? scores.sharedAnalysis.bestPv.join(" ") : "—"} />
                <EvaluationRow label="Played Principal Variation" value={Array.isArray(scores.sharedAnalysis?.playedPv) && scores.sharedAnalysis.playedPv.length ? scores.sharedAnalysis.playedPv.join(" ") : "—"} />
                <EvaluationRow label="Best Move Evaluation Perspective" value={formatPerspective(scores.bestEvaluationPerspective)} />
                <EvaluationRow label="Played Evaluation Perspective" value={formatPerspective(scores.playedEvaluationPerspective)} />
                <EvaluationRow label={`${accuracyLabel} CPL`} value={Number.isFinite(scores.winningAccuracyCpl) ? `${Math.round(scores.winningAccuracyCpl)} cp` : "—"} />
                {scores.mateComparison?.description ? <EvaluationRow label="Mate Comparison" value={scores.mateComparison.description} /> : null}
                <EvaluationRow label="Win% Before" value={Number.isFinite(scores.winPercentBefore) ? `${formatWinPercent(scores.winPercentBefore)}%` : "—"} />
                <EvaluationRow label="Win% After" value={Number.isFinite(scores.winPercentAfter) ? `${formatWinPercent(scores.winPercentAfter)}%` : "—"} />
                <EvaluationRow label="Win% Drop" value={Number.isFinite(scores.winPercentLoss) ? `${formatWinPercent(scores.winPercentLoss)}%` : "—"} />
                <EvaluationRow label="Raw Accuracy Before Clamping" value={Number.isFinite(scores.rawAccuracyBeforeClamping) ? `${Number(scores.rawAccuracyBeforeClamping).toFixed(4)}%` : "—"} />
                <EvaluationRow label="Requested Search Depth" value={Number.isFinite(scores.requestedDepth) ? scores.requestedDepth : "—"} />
                <EvaluationRow label="Best Search Completed Depth" value={Number.isFinite(scores.bestCompletedDepth) ? scores.bestCompletedDepth : "—"} />
                <EvaluationRow label="Best Search Reported Depth" value={Number.isFinite(scores.bestReportedDepth) ? scores.bestReportedDepth : "—"} />
                <EvaluationRow label="Student Search Completed Depth" value={Number.isFinite(scores.studentCompletedDepth) ? scores.studentCompletedDepth : "—"} />
                <EvaluationRow label="Student Search Reported Depth" value={Number.isFinite(scores.studentReportedDepth) ? scores.studentReportedDepth : "—"} />
                <EvaluationRow label="Decision Quality Best Search Depth" value={Number.isFinite(scores.qualityBestDepth) ? scores.qualityBestDepth : "—"} />
                <EvaluationRow label="Decision Quality Student Search Depth" value={Number.isFinite(scores.qualityStudentDepth) ? scores.qualityStudentDepth : "—"} />
                <EvaluationRow label="Best Move Search Mode" value={scores.qualitySearchMode === "fixed-depth-shared-analysis" ? `Fixed depth (go depth ${scores.qualitySearchDepthLimit ?? 18})` : scores.qualitySearchMode || "—"} />
                <EvaluationRow label="Played Move Search Mode" value={scores.qualitySearchMode === "fixed-depth-shared-analysis" ? `Fixed depth (go depth ${scores.qualitySearchDepthLimit ?? 18})` : scores.qualitySearchMode || "—"} />
                <EvaluationRow label="Best Evaluation Source" value={scores.bestEvaluationSource || "—"} />
                <EvaluationRow label={`${accuracyLabel} Best Search Mode`} value={scores.searchLimit === "depth" ? `Fixed Depth (go depth ${scores.bestSearchDepthLimit ?? 18})` : scores.searchLimit || "—"} />
                <EvaluationRow label={`${accuracyLabel} Played Search Mode`} value={scores.searchLimit === "depth" ? `Fixed Depth (go depth ${scores.playedSearchDepthLimit ?? 18})` : scores.searchLimit || "—"} />
                <EvaluationRow label={`${accuracyLabel} Formula`} value="CPL = max(0, Best Eval − Student Eval); 100 × exp(−CPL / 250)" />
                {scores.winningAccuracyStatus ? <EvaluationRow label={`${accuracyLabel} Status`} value={String(scores.winningAccuracyStatus)} /> : null}
                {scores.qualityTagError ? <EvaluationRow label="Quality Evaluation Status" value={String(scores.qualityTagError)} /> : null}
                {scores.consistencyError ? <EvaluationRow label="Analysis Consistency Error" value={String(scores.consistencyError)} /> : null}
                {Number.isFinite(scores.decisionDepth) ? <EvaluationRow label="Maximum Reported Depth (all searches)" value={scores.decisionDepth} /> : null}
                {scores.decisionError ? <EvaluationRow label="Evaluation Status" value={String(scores.decisionError)} /> : null}
              </div>
            </details>
          </section>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", columnGap: 8, rowGap: 6, padding: "9px 0", lineHeight: 1.4, fontSize: 13 }}>
            <strong>{accuracyLabel}</strong>
            <strong>{winningAccuracy}</strong>
            <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>Decision Making Quality</strong>
            <span style={{ justifySelf: "end", textAlign: "right" }}>{scores.qualityTag ? <QualityTag tag={scores.qualityTag} /> : scores.qualityPending || scores.decisionPending ? <>Calculating{String.fromCodePoint(0x2026)}</> : String.fromCodePoint(0x2014)}</span>
          </div>
        )
      ) : null}
    </aside>
  );
}
