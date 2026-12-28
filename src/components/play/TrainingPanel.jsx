import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';

const PANEL_MIN_W = 280;
const PANEL_MIN_H = 220;
const PREFS_KEY = 'iq4u_training_panel_prefs_v1';
const NAV_BUTTON_STYLE = { border: 0, borderRadius: 6, padding: '7px 14px', color: '#fff', fontWeight: 700, background: 'linear-gradient(135deg, #2563eb, #7c3aed)', cursor: 'pointer' };
const MOVE_FONT_STYLE = { background: 'linear-gradient(90deg, #1d4ed8, #06b6d4)', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', fontWeight: 700 };

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch { return {}; }
}
function savePrefs(p) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p || {})); } catch {}
}

function moveLabel(sub) {
  if (sub?.san) return sub.san;
  if (sub?.attemptedSan) return sub.attemptedSan;
  if (sub?.from && sub?.to) return `${sub.from}-${sub.to}${sub.promotion ? `=${String(sub.promotion).toUpperCase()}` : ''}`;
  return 'Move';
}

function legalityOptions(fen) {
  try { return new Chess(fen).moves({ verbose: true }) || []; } catch { return []; }
}

export default function TrainingPanel({ playTraining, open, onClose }) {
  const t = playTraining || {};
  const [minimized, setMinimized] = useState(false);
  const [prefs, setPrefs] = useState(() => {
    const p = loadPrefs();
    return {
      x: Number.isFinite(p.x) ? p.x : 24,
      y: Number.isFinite(p.y) ? p.y : 90,
      w: Number.isFinite(p.w) ? p.w : 360,
      h: Number.isFinite(p.h) ? p.h : 520,
      scale: Number.isFinite(p.scale) ? p.scale : 1,
      opportunityFontSize: Number.isFinite(p.opportunityFontSize) ? p.opportunityFontSize : 16,
      moveFontSize: Number.isFinite(p.moveFontSize) ? p.moveFontSize : 13,
      ...p,
    };
  });
  const [drag, setDrag] = useState(null);
  const [resize, setResize] = useState(null);
  const panelRef = useRef(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [recoveryMove, setRecoveryMove] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [opportunityIndex, setOpportunityIndex] = useState(0);
  const [levelDraft, setLevelDraft] = useState(String(t.trainingLevel ?? 3));
  const [expandedOpportunityId, setExpandedOpportunityId] = useState(null);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window === 'undefined' ? 1024 : window.innerWidth,
    height: typeof window === 'undefined' ? 768 : window.innerHeight,
  }));
  useEffect(() => {
    setLevelDraft(String(t.trainingLevel ?? 3));
  }, [t.trainingLevel]);
  const commitLevelDraft = () => {
    const parsed = Math.floor(Number(levelDraft));
    if (!Number.isFinite(parsed)) {
      setLevelDraft(String(t.trainingLevel ?? 3));
      return;
    }
    const next = Math.max(1, Math.min(20, parsed));
    setLevelDraft(String(next));
    t.setTrainingLevel?.(next);
  };
  useEffect(() => {
    const updateViewport = () => setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);
  const viewportWidth = viewportSize.width;
  const viewportHeight = viewportSize.height;
  const mobileViewport = viewportWidth < 600;
  const panelScale = mobileViewport ? Math.min(prefs.scale || 1, 1) : (prefs.scale || 1);
  const availableWidth = Math.max(200, viewportWidth - 16);
  const availableHeight = Math.max(160, viewportHeight - 16);
  const panelWidth = Math.max(Math.min(PANEL_MIN_W, availableWidth / panelScale), Math.min(prefs.w, availableWidth / panelScale));
  const panelHeight = Math.max(Math.min(PANEL_MIN_H, availableHeight / panelScale), Math.min(prefs.h, availableHeight / panelScale));
  const panelX = Math.max(0, Math.min(prefs.x, viewportWidth - panelWidth * panelScale - 8));
  const panelY = Math.max(0, Math.min(prefs.y, viewportHeight - panelHeight * panelScale - 8));

  useEffect(() => {
    const timer = setTimeout(() => savePrefs(prefs), 180);
    return () => clearTimeout(timer);
  }, [prefs]);
  useEffect(() => {
    if (!drag) return;
    const onMove = (e) => {
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      const scale = Math.min(prefs.scale || 1, window.innerWidth < 600 ? 1 : (prefs.scale || 1));
      const maxX = Math.max(0, window.innerWidth - panelWidth * scale - 8);
      const maxY = Math.max(0, window.innerHeight - panelHeight * scale - 8);
      setPrefs((p) => ({ ...p, x: Math.max(0, Math.min(maxX, drag.ox + dx)), y: Math.max(0, Math.min(maxY, drag.oy + dy)) }));
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); };
  }, [drag, prefs.scale, panelWidth, panelHeight]);

  useEffect(() => {
    if (!resize) return;
    const onMove = (e) => {
      const scale = Math.min(prefs.scale || 1, window.innerWidth < 600 ? 1 : (prefs.scale || 1));
      const dx = (e.clientX - resize.sx) / scale;
      const dy = (e.clientY - resize.sy) / scale;
      const minW = Math.min(PANEL_MIN_W, Math.max(200, window.innerWidth - 16));
      const minH = Math.min(PANEL_MIN_H, Math.max(160, window.innerHeight - 16));
      const maxW = Math.max(minW, Math.min(720, window.innerWidth - 16) / scale);
      const maxH = Math.max(minH, Math.min(900, window.innerHeight - 16) / scale);
      setPrefs((p) => ({
        ...p,
        ...(resize.axis.includes('x') ? { w: Math.max(minW, Math.min(maxW, resize.ow + dx)) } : {}),
        ...(resize.axis.includes('y') ? { h: Math.max(minH, Math.min(maxH, resize.oh + dy)) } : {}),
      }));
    };
    const onUp = () => setResize(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [resize, prefs.scale]);

  const activeTurn = t.activeTurn;
  const phase = t.phase || activeTurn?.phase || 'idle';
  const studentOpportunityDetectionEnabled = typeof activeTurn?.studentOpportunityDetectionEnabled === 'boolean'
    ? activeTurn.studentOpportunityDetectionEnabled
    : !!activeTurn?.opportunityValidationEnabled;
  const topics = t.levelTopics?.topics || [];
  const currentOpportunity = topics[opportunityIndex];
  const selectedTopicId = activeTurn?.draft?.selectedTopicId || topics[0]?.id || null;
  const submissions = activeTurn?.draft?.submissions || [];
  const hasLegalSubmission = submissions.some((submission) => submission?.chessLegal === true);
  const currentOpportunitySubmissions = studentOpportunityDetectionEnabled
    ? submissions.filter((submission) => submission.topicId === currentOpportunity?.id)
    : submissions;
  const positionSearchAccuracy = activeTurn?.searchAccuracy || activeTurn?.completedTurn?.searchAccuracy || null;
  const results = t.searchBatch?.results || [];
  const directAnalysisTopics = Array.isArray(t.searchBatch?.analysis?.topics) ? t.searchBatch.analysis.topics : [];
  const analysisTopics = directAnalysisTopics.length
    ? directAnalysisTopics
    : Object.values(t.searchBatch?.analysis?.opportunitiesByTopic || {});
  const hasMissedAnalysis = activeTurn?.missedAnalysisAvailable === true
    || t.searchBatch?.analysis?.ok === true
    || (Array.isArray(activeTurn?.missedOpportunities) && activeTurn?.missedAnalysisAvailable !== false && studentOpportunityDetectionEnabled);
  const decisionOpportunities = useMemo(() => {
    if (!studentOpportunityDetectionEnabled) return [];
    const submittedMoveKeys = new Set();
    for (const submission of submissions) {
      const topicId = submission.topicId || '';
      const from = typeof submission.from === 'string' ? submission.from.trim().toLowerCase() : '';
      const to = typeof submission.to === 'string' ? submission.to.trim().toLowerCase() : '';
      const promotion = submission.promotion ? String(submission.promotion).toLowerCase() : '';
      const san = typeof submission.san === 'string' ? submission.san.trim() : '';
      if (from && to) submittedMoveKeys.add(`${topicId}::${from}${to}${promotion}`);
      if (san) submittedMoveKeys.add(`${topicId}::san:${san}`);
    }
    const liveTopics = analysisTopics.length ? analysisTopics : null;
    if (!liveTopics) {
      const cachedMissed = activeTurn?.missedOpportunities || activeTurn?.completedTurn?.missedOpportunities;
      return Array.isArray(cachedMissed)
        ? cachedMissed.map((opportunity) => ({
          ...opportunity,
          topicLabel: opportunity.topicLabel || topics.find((topic) => topic.id === opportunity.topicId)?.label || opportunity.topicId || 'Opportunity',
          matched: false,
        }))
        : [];
    }
    return liveTopics.flatMap((topicResult) => {
      const topicLabel = topics.find((topic) => topic.id === topicResult.topicId)?.label || topicResult.label || topicResult.topicId;
      return (topicResult.opportunities || [])
        .map((opportunity) => {
          const topicId = opportunity.topicId || topicResult.topicId || '';
          const acceptableMoves = Array.isArray(opportunity.acceptableMoves) && opportunity.acceptableMoves.length
            ? opportunity.acceptableMoves
            : [opportunity];
          const moveWritten = acceptableMoves.some((candidate) => {
            const from = typeof candidate.from === 'string' ? candidate.from.trim().toLowerCase() : '';
            const to = typeof candidate.to === 'string' ? candidate.to.trim().toLowerCase() : '';
            const promotion = candidate.promotion ? String(candidate.promotion).toLowerCase() : '';
            const san = typeof candidate.san === 'string' ? candidate.san.trim() : '';
            return (from && to && submittedMoveKeys.has(`${topicId}::${from}${to}${promotion}`))
              || (san && submittedMoveKeys.has(`${topicId}::san:${san}`));
          });
          return { ...opportunity, topicId, topicLabel, matched: moveWritten };
        })
        .filter((opportunity) => !opportunity.matched);
    });
  }, [studentOpportunityDetectionEnabled, activeTurn?.missedOpportunities, activeTurn?.completedTurn?.missedOpportunities, analysisTopics, results, submissions, t.searchBatch, topics]);
  const recoveryMoves = useMemo(() => legalityOptions(activeTurn?.originalFen), [activeTurn?.originalFen]);

  useEffect(() => { setRecoveryMove(''); }, [activeTurn?.turnKey, phase]);
  useEffect(() => {
    if (!activeTurn) { setOpportunityIndex(0); return; }
    const selectedIndex = topics.findIndex((topic) => topic.id === activeTurn.draft?.selectedTopicId);
    setOpportunityIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [activeTurn?.turnKey, topics]);
  useEffect(() => {
    if (!open) return;
    setSettingsOpen(false);
  }, [open]);

  if (!open && !minimized) return null;

  const requestOff = () => {
    if (t.isIncompleteSearchDraft) { setConfirmOff(true); return; }
    t.setTrainingEnabled?.(false);
  };
  const confirmTurnOff = () => {
    setConfirmOff(false);
    t.setTrainingEnabled?.(false); // hook discards incomplete draft
  };

  const goToOpportunity = (index) => {
    const boundedIndex = Math.max(0, Math.min(topics.length - 1, index));
    setOpportunityIndex(boundedIndex);
    if (topics[boundedIndex]?.id) t.setSelectedTopicId?.(topics[boundedIndex].id);
  };

  const submitRecovery = async () => {
    const mv = recoveryMoves.find((m) => `${m.from}${m.to}${m.promotion || ''}` === recoveryMove);
    if (!mv) return;
    await t.chooseDecisionSubmission?.({ ...mv, chessLegal: true, topicId: 'dm-recovery', submissionId: `recovery_${mv.from}${mv.to}${mv.promotion || ''}` }, { recovery: true });
  };

  const shellStyle = minimized ? {
    position: 'fixed', right: 12, bottom: 12, zIndex: 9995,
  } : {
    position: 'fixed', left: panelX, top: panelY, width: panelWidth, height: panelHeight,
    minWidth: Math.min(PANEL_MIN_W, Math.max(200, viewportWidth - 16)), minHeight: Math.min(PANEL_MIN_H, Math.max(160, viewportHeight - 16)), maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100dvh - 16px)', zIndex: 9995,
    transform: `scale(${panelScale})`, transformOrigin: 'top left',
    border: '1px solid transparent', borderRadius: 11,
    background: 'linear-gradient(#fff, #fff) padding-box, linear-gradient(135deg, #22c55e, #0f766e, #86efac) border-box',
  };

  return (
    <>
      {confirmOff && (
        <div className="play-training-confirm-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', color: '#111', borderRadius: 10, padding: 16, maxWidth: 360, width: 'calc(100vw - 32px)' }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Turn off Training?</div>
            <div style={{ fontSize: 13, marginBottom: 12 }}>Your current move submission is not finished. Turning off Training will discard that unfinished submission. Completed results stay saved.</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setConfirmOff(false)}>Keep Training On</button>
              <button type="button" onClick={confirmTurnOff}>Discard and Turn Off</button>
            </div>
          </div>
        </div>
      )}
      {minimized ? (t.trainingEnabled ? (
        <button
          type="button"
          aria-label="Restore Opportunity Training panel"
          title="Opportunity Training"
          style={{ ...shellStyle, width: 60, height: 60, padding: 0, border: '1px solid #86efac', borderRadius: '50%', background: 'linear-gradient(135deg, #4ade80 0%, #16a34a 48%, #065f46 100%)', color: '#fff', boxShadow: '0 8px 22px rgba(6, 95, 70, .4), inset 0 1px 3px rgba(255,255,255,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, cursor: 'pointer' }}
          onClick={() => setMinimized(false)}
          data-testid="training-panel-minimized"
        >
          ♟
        </button>
      ) : null) : (
        <div ref={panelRef} className="play-training-panel" style={{ ...shellStyle, overflow: 'visible' }} data-testid="training-panel">
          <div
            className="play-training-panel-header"
            onPointerDown={(e) => { if (e.target.closest('button,input,select,textarea')) return; e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} setDrag({ sx: e.clientX, sy: e.clientY, ox: panelX, oy: panelY }); }}
            style={{ cursor: 'move', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', background: 'linear-gradient(120deg, #15803d, #16a34a, #065f46)', color: '#fff', borderRadius: '10px 10px 0 0' }}
          >
            <strong style={{ fontSize: 13 }}>Opportunity Training</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" aria-label="Minimize panel" title="Minimize panel" onClick={() => setMinimized(true)} style={{ width: 32, fontSize: 22, lineHeight: 1, fontWeight: 700 }}>−</button>
              <button type="button" aria-label="Training settings" title="Training settings" onClick={() => setSettingsOpen((value) => !value)}>⚙</button>
              {t.syncOwner?.stale && !t.currentRoom ? (
                <button type="button" disabled={t.takeoverPending} onClick={() => t.takeOverTrainingOwnership?.()} style={{ fontSize: 11 }}>
                  {t.takeoverPending ? 'Taking over…' : 'Take Over'}
                </button>
              ) : null}
            </div>
          </div>
          <div style={{ background: '#fff', color: '#111', border: '1px solid #cbd5e1', borderTop: 0, borderRadius: '0 0 10px 10px', height: 'calc(100% - 42px)', overflow: 'auto', padding: 10, fontSize: 13 }}>
            <div style={{ fontSize: 12, color: '#555', marginBottom: 8 }}>
              Level {t.trainingLevel} • {phase}
              {t.syncStatus?.message && t.syncStatus.message !== 'Training/game saved.' ? <div style={{ marginTop: 4, color: t.syncOwner?.stale ? '#b45309' : '#555' }}>{t.syncStatus.message}</div> : null}
              {t.trainingNotice && t.trainingNotice !== 'Move submission started for this position.' ? <div style={{ marginTop: 4, color: '#0b5' }}>{t.trainingNotice}</div> : null}
            </div>

            {settingsOpen && (
              <section aria-label="Training settings" style={{ margin: '0 0 10px', padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#f8fafc' }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Training Settings</div>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 8 }}>
                  Training level
                  <input
                    type="number"
                    min={1}
                    max={20}
                    step={1}
                    value={levelDraft}
                    onChange={(event) => setLevelDraft(event.target.value)}
                    onBlur={commitLevelDraft}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        commitLevelDraft();
                        event.currentTarget.blur();
                      }
                    }}
                    style={{ width: 64 }}
                    aria-label="Training level"
                    data-testid="training-panel-level"
                  />
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, marginBottom: 8 }}>
                  Training side
                  <select aria-label="Training side" value={t.trainingColor || 'white'} onChange={(event) => t.setTrainingColor?.(event.target.value)} data-testid="training-side">
                    <option value="white">White</option>
                    <option value="black">Black</option>
                  </select>
                </label>
                <label style={{ display: 'block', marginTop: 10, fontSize: 12 }}>Panel width: {prefs.w}px
                  <input type="range" min={PANEL_MIN_W} max={720} value={prefs.w} onChange={(e) => setPrefs((p) => ({ ...p, w: Number(e.target.value) }))} style={{ display: 'block', width: '100%' }} aria-label="Panel width" />
                </label>
                <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Panel height: {prefs.h}px
                  <input type="range" min={PANEL_MIN_H} max={900} value={prefs.h} onChange={(e) => setPrefs((p) => ({ ...p, h: Number(e.target.value) }))} style={{ display: 'block', width: '100%' }} aria-label="Panel height" />
                </label>
                <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Panel scale: {Math.round((prefs.scale || 1) * 100)}%
                  <input type="range" min={70} max={140} value={Math.round((prefs.scale || 1) * 100)} onChange={(e) => setPrefs((p) => ({ ...p, scale: Number(e.target.value) / 100 }))} style={{ display: 'block', width: '100%' }} aria-label="Panel scale" />
                </label>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 12 }}>Opportunity name font size
                  <input type="number" min={12} max={32} value={prefs.opportunityFontSize} onChange={(e) => setPrefs((p) => ({ ...p, opportunityFontSize: Math.max(12, Math.min(32, Number(e.target.value) || 16)) }))} style={{ width: 64 }} aria-label="Opportunity name font size" data-testid="training-opportunity-font-size" />
                </label>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 12 }}>Student move font size
                  <input type="number" min={11} max={28} value={prefs.moveFontSize} onChange={(e) => setPrefs((p) => ({ ...p, moveFontSize: Math.max(11, Math.min(28, Number(e.target.value) || 13)) }))} style={{ width: 64 }} aria-label="Student move font size" data-testid="training-move-font-size" />
                </label>
                {!t.trainingEnabled ? <div style={{ marginTop: 6, color: '#64748b', fontSize: 11 }}>Turn on Training Mode to start a training turn.</div> : null}
              </section>
            )}

            {!t.trainingEnabled && !settingsOpen && <div>Training is off.</div>}

            {t.trainingEnabled && !activeTurn && !t.syncOwner?.stale && t.syncStatus?.state !== 'error' && (
              <div>
                <div>Waiting for {t.trainingColor === 'black' ? 'Black' : 'White'} to move.</div>
                {t.opportunityDetectionEnabled !== false && topics[0] ? <div style={{ marginTop: 8 }}><strong>First opportunity:</strong> {topics[0].label}</div> : null}
                {t.lastCompletedTurn ? <div style={{ marginTop: 8 }}><strong>Last completed turn saved.</strong></div> : null}
              </div>
            )}

            {t.trainingEnabled && activeTurn && phase === 'search' && (
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>{studentOpportunityDetectionEnabled ? `Opportunity ${opportunityIndex + 1} of ${topics.length}` : 'Move Submission'}</div>
                {studentOpportunityDetectionEnabled ? (
                  <div data-testid="training-position-search-counter" aria-live="polite" style={{ marginBottom: 8, padding: '6px 8px', border: '1px solid #bfdbfe', borderRadius: 6, background: '#eff6ff', color: '#123b75', fontSize: 12, fontWeight: 600 }}>
                    Position Search · Found {Number(positionSearchAccuracy?.uniqueCorrectFound) || 0}/{Number.isFinite(positionSearchAccuracy?.actualOpportunityCount) ? positionSearchAccuracy.actualOpportunityCount : '—'}
                    {' · '}Wrong {Number(positionSearchAccuracy?.randomWrongAttempts) || 0}
                    {' · '}Illegal {Number(positionSearchAccuracy?.illegalAttempts) || 0}
                    {Number.isFinite(positionSearchAccuracy?.accuracy) ? ` · ${positionSearchAccuracy.accuracy}%` : ''}
                  </div>
                ) : <div style={{ marginBottom: 8 }}>Submit any legal move from this position.</div>}
                {studentOpportunityDetectionEnabled && <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <strong style={{ color: '#15803d', fontSize: prefs.opportunityFontSize }}>{currentOpportunity?.label || 'No configured opportunity'}</strong>
                  {currentOpportunity && <button type="button" aria-label={`${expandedOpportunityId === currentOpportunity.id ? 'Hide' : 'Show'} ${currentOpportunity.label} instructions`} aria-expanded={expandedOpportunityId === currentOpportunity.id} onClick={() => setExpandedOpportunityId((id) => id === currentOpportunity.id ? null : currentOpportunity.id)} style={{ border: 0, background: 'transparent', color: '#15803d', fontSize: 18, fontWeight: 700, cursor: 'pointer', padding: '0 4px' }}>{expandedOpportunityId === currentOpportunity.id ? '⌃' : '⌄'}</button>}
                </div>}
                {studentOpportunityDetectionEnabled && expandedOpportunityId === currentOpportunity?.id && (
                  <div style={{ margin: '0 0 8px', padding: 8, borderRadius: 6, background: '#f0fdf4', color: '#166534', fontSize: 12 }}>
                    {Array.isArray(currentOpportunity?.instructions) ? <ul style={{ margin: '0 0 0 18px', padding: 0 }}>{currentOpportunity.instructions.map((instruction, i) => <li key={i}>{instruction}</li>)}</ul>
                      : typeof currentOpportunity?.instructions === 'string' ? currentOpportunity.instructions
                      : Array.isArray(currentOpportunity?.definition?.steps) ? <ul style={{ margin: '0 0 0 18px', padding: 0 }}>{currentOpportunity.definition.steps.map((step, i) => <li key={i}>{step}</li>)}</ul>
                      : Array.isArray(currentOpportunity?.priority) ? <ul style={{ margin: '0 0 0 18px', padding: 0 }}>{currentOpportunity.priority.map((step, i) => <li key={i}>{step}</li>)}</ul>
                      : currentOpportunity?.definitionNote || (currentOpportunity?.definitionStatus === 'pending' ? 'Instructions have not been added yet.' : 'No instructions have been added yet.')}
                  </div>
                )}
                <div style={{ marginBottom: 8 }}>
                  <strong>Added moves ({currentOpportunitySubmissions.length})</strong>
                  <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                    {currentOpportunitySubmissions.map((s, index) => (
                      <li key={s.submissionId} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                        <span style={{ color: '#334155', fontWeight: 700, fontSize: prefs.moveFontSize }}>{index + 1}.</span>
                        <span style={{ ...MOVE_FONT_STYLE, fontSize: prefs.moveFontSize }}>{moveLabel(s)}</span>
                        <button type="button" onClick={() => t.removeSearchSubmission?.(s.submissionId)} aria-label={`Remove move ${moveLabel(s)}`} title="Remove move" data-testid={`training-remove-move-${s.submissionId}`} style={{ border: 0, background: 'transparent', color: '#dc2626', fontWeight: 800, fontSize: 48, lineHeight: 1, cursor: 'pointer', padding: 0, minWidth: 40, minHeight: 40 }}>×</button>
                      </li>
                    ))}
                    {!currentOpportunitySubmissions.length && <li>No moves added for this opportunity yet.</li>}
                  </ul>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  {studentOpportunityDetectionEnabled && <button type="button" onClick={() => goToOpportunity(opportunityIndex - 1)} disabled={opportunityIndex === 0} style={opportunityIndex === 0 ? { ...NAV_BUTTON_STYLE, background: '#94a3b8', cursor: 'not-allowed' } : NAV_BUTTON_STYLE} data-testid="training-previous-opportunity">Previous</button>}
                  {studentOpportunityDetectionEnabled && opportunityIndex < topics.length - 1 ? (
                    <button type="button" onClick={() => goToOpportunity(opportunityIndex + 1)} style={NAV_BUTTON_STYLE} data-testid="training-next-opportunity">Next</button>
                  ) : (
                    <button type="button" onClick={() => t.finishAnalysis?.()} disabled={!hasLegalSubmission} title={!hasLegalSubmission ? 'Add at least one legal move to continue.' : undefined} style={!hasLegalSubmission ? { ...NAV_BUTTON_STYLE, background: '#94a3b8', cursor: 'not-allowed' } : NAV_BUTTON_STYLE} data-testid="training-finish-analysis">Finish Analysis</button>
                  )}
                </div>
              </div>
            )}

            {t.trainingEnabled && activeTurn && phase === 'search-results' && (
              <div>
                <div style={{ fontWeight: 700, fontSize: 26, marginBottom: 8 }}>Move Review</div>
                <ul style={{ margin: '0 0 10px 18px', padding: 0 }}>
                  {results.map((r, i) => {
                    const sub = r.submission || {};
                    const topicId = r.topicId || sub.topicId;
                    const label = studentOpportunityDetectionEnabled ? (topics.find((x) => x.id === topicId)?.label || topicId) : 'Student move';
                    const status = studentOpportunityDetectionEnabled
                      ? (r.status === 'correct' ? 'Good find' : r.status === 'illegal' ? '' : r.status === 'pending-definition' ? 'Not checked yet' : '')
                      : (r.status === 'legal' ? 'Legal move' : 'Illegal Move');
                    return (
                      <li key={sub.submissionId || i} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <strong style={{ ...MOVE_FONT_STYLE, fontSize: prefs.moveFontSize }}>{moveLabel(sub)}</strong>
                        <span style={{ color: '#15803d', fontWeight: 600 }}>{label}</span>
                        {status ? <span>: {status}</span> : null}
                        <button type="button" onClick={() => t.removeSearchSubmission?.(sub.submissionId)} aria-label={`Remove move ${moveLabel(sub)}`} title="Remove move" data-testid={`training-remove-reviewed-move-${sub.submissionId}`} style={{ border: 0, background: 'transparent', color: '#dc2626', fontWeight: 800, fontSize: 30, lineHeight: 1, cursor: 'pointer', padding: 0, minWidth: 28, minHeight: 28 }}>×</button>
                      </li>
                    );
                  })}
                  {!results.length && <li>No submitted moves to review.</li>}
                </ul>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <button type="button" onClick={() => { if (studentOpportunityDetectionEnabled) goToOpportunity(topics.length - 1); t.returnToSearch?.(); }} style={NAV_BUTTON_STYLE} data-testid="training-review-previous">Previous</button>
                  <button type="button" onClick={() => t.startDecisionMaking?.()} disabled={!hasLegalSubmission} title={!hasLegalSubmission ? 'Add at least one legal move to continue.' : undefined} style={!hasLegalSubmission ? { ...NAV_BUTTON_STYLE, background: '#94a3b8', cursor: 'not-allowed' } : NAV_BUTTON_STYLE} data-testid="training-start-dm">Review Moves</button>
                </div>
              </div>
            )}

            {t.trainingEnabled && activeTurn && (phase === 'decision' || phase === 'evaluating' || phase === 'dm-recovery') && (
              <div>
                <div style={{ fontWeight: 700, fontSize: 26, marginBottom: 8 }}>{studentOpportunityDetectionEnabled ? 'Decision Making' : 'Move Selection'}</div>
                <div style={{ fontSize: 12, marginBottom: 8 }}>Choose a legal submitted move to play. Illegal moves do not move the board.</div>
                <ul style={{ margin: '0 0 10px 18px', padding: 0 }}>
                  {submissions.map((s) => {
                    const result = results.find((r) => r.submission?.submissionId === s.submissionId);
                    const label = studentOpportunityDetectionEnabled ? (topics.find((x) => x.id === s.topicId)?.label || s.topicId) : 'Student move';
                    const isLegal = s.chessLegal === true;
                    const status = !isLegal ? 'Illegal Move' : (studentOpportunityDetectionEnabled ? (result?.status === 'correct' ? 'Good find' : result?.status === 'pending-definition' ? 'Not checked yet' : '') : 'Legal move');
                    return (
                      <li key={s.submissionId} style={{ marginBottom: 6, padding: isLegal ? '2px 4px' : '5px 7px', border: isLegal ? '1px solid transparent' : '1px solid #fca5a5', borderRadius: 6, background: isLegal ? 'transparent' : '#fef2f2' }}>
                        <button type="button" onClick={() => t.chooseDecisionSubmission?.(s)} style={{ marginRight: 6, opacity: isLegal ? 1 : 0.55, cursor: isLegal ? 'pointer' : 'not-allowed' }} disabled={!isLegal || t.dmStatus?.state === 'evaluating'} title={isLegal ? 'Choose this legal move' : 'Illegal moves cannot be selected'}>
                          {t.dmStatus?.state === 'evaluating' ? 'Working…' : 'Choose'}
                        </button>
                        <span><strong style={{ color: '#15803d' }}>{label}:</strong> <span style={isLegal ? { ...MOVE_FONT_STYLE, fontSize: prefs.moveFontSize } : { fontSize: prefs.moveFontSize, color: '#b91c1c', WebkitTextFillColor: '#b91c1c', fontWeight: 800 }}>{moveLabel(s)}</span>{status ? <span style={{ color: isLegal ? '#334155' : '#b91c1c', fontWeight: isLegal ? 400 : 800 }}> — {status}</span> : null}</span>
                      </li>
                    );
                  })}
                  {!submissions.length && <li>No moves were submitted. Use recovery only if needed to continue.</li>}
                </ul>
                {studentOpportunityDetectionEnabled ? (
                  <div style={{ margin: '0 0 10px', padding: '8px 10px', border: '1px solid #fecaca', borderRadius: 6, background: '#fff1f2' }}>
                    <div style={{ color: '#b91c1c', fontWeight: 800, fontSize: 12, marginBottom: 4 }}>Missed opportunities</div>
                    {decisionOpportunities.length ? (
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {decisionOpportunities.map((opportunity, index) => (
                          <li key={opportunity.opportunityId || `${opportunity.topicId || 'opportunity'}-${opportunity.from || index}-${opportunity.to || index}`} style={{ marginBottom: 2 }}>
                            <strong style={{ color: '#b91c1c', fontSize: prefs.moveFontSize }}>{opportunity.san || `${opportunity.from || '?'}-${opportunity.to || '?'}`}</strong>
                            <span style={{ color: '#7f1d1d', fontSize: 12 }}> - {opportunity.topicLabel} (missed)</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div style={{ color: hasMissedAnalysis ? '#166534' : '#92400e', fontSize: 12 }}>
                        {hasMissedAnalysis ? 'No missed opportunities.' : 'Opportunity analysis is not available for this position yet.'}
                      </div>
                    )}
                  </div>
                ) : null}
                {t.dmIllegalAttempts ? <div style={{ fontSize: 12, color: '#b45309' }}>Illegal choices: {t.dmIllegalAttempts}</div> : null}
                {t.dmStatus?.message ? <div style={{ marginTop: 8, fontSize: 12 }}>{t.dmStatus.message}</div> : null}
              </div>
            )}

            {t.trainingEnabled && activeTurn && phase === 'complete' && (
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Turn Complete</div>
                <div>Your move was played. Waiting for the opponent to move.</div>
                {studentOpportunityDetectionEnabled && topics[0] ? <div style={{ marginTop: 8 }}><strong>Next opportunity:</strong> {topics[0].label}</div> : null}
                <div style={{ marginTop: 8, fontSize: 12, color: '#64748b' }}>Completed training turns: {t.completedTurnRecords?.length || 0}.</div>
              </div>
            )}

            {t.trainingEnabled && activeTurn && phase === 'disqualified' && (
              <div role="alert">Illegal Move. You are disqualified.</div>
            )}

          </div>
          {!minimized && <>
            <button type="button" aria-label="Resize panel width" title="Drag to resize width" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} setResize({ sx: e.clientX, sy: e.clientY, ow: panelWidth, oh: panelHeight, axis: 'x' }); }} style={{ position: 'absolute', right: -12, top: 48, bottom: 38, width: 28, padding: 0, border: 0, borderRadius: 14, background: 'rgba(21, 128, 61, .12)', cursor: 'ew-resize', touchAction: 'none', zIndex: 5 }} />
            <button type="button" aria-label="Resize panel height" title="Drag to resize height" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} setResize({ sx: e.clientX, sy: e.clientY, ow: panelWidth, oh: panelHeight, axis: 'y' }); }} style={{ position: 'absolute', left: 16, right: 38, bottom: -12, height: 28, padding: 0, border: 0, borderRadius: 14, background: 'rgba(21, 128, 61, .12)', cursor: 'ns-resize', touchAction: 'none', zIndex: 5 }} />
            <button type="button" aria-label="Resize panel width and height" title="Drag to resize" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} setResize({ sx: e.clientX, sy: e.clientY, ow: panelWidth, oh: panelHeight, axis: 'xy' }); }} style={{ position: 'absolute', right: -12, bottom: -12, width: 40, height: 40, padding: 0, border: '2px solid #fff', borderRadius: 12, background: 'linear-gradient(135deg, #16a34a, #065f46)', color: '#fff', boxShadow: '0 2px 8px #0004', cursor: 'nwse-resize', touchAction: 'none', zIndex: 6 }}>↘</button>
          </>}
        </div>
      )}
    </>
  );
}
