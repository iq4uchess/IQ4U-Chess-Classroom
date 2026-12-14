import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { lessonManifest } from "../lessons/manifest.js";
import { saveLessonProgress } from "../services/firebase";
import { validateLessonForLevel } from "../utils/lessonAccess.js";
import { useLanguage } from "../i18n/LanguageProvider";
import { useTranslation } from "../i18n/useTranslation";
import {
  resolveTeachingPage,
  resolveAssessmentQuestion,
  isMcqCorrectById,
  normalizeBaseOptions,
  mapLegacyTextToOptionId,
} from "../i18n/resolver";
import { getUiStrings } from "../i18n/languages";
import LanguageControl from "../i18n/LanguageControl";

export default function Classroom() {
  const { levelId = "beginner-1", lessonId } = useParams();
  const [lesson, setLesson] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [denyReason, setDenyReason] = useState("");
  const { user, loading, canAccessLesson, permissionsVersion, authorizationReady } = useAuth();
  const navigate = useNavigate();

  // Fail closed: never render lesson content while authorization is unresolved.
  if (!authorizationReady) {
    return <div className="page"><div className="card" style={{ marginTop: "24px", textAlign: "center" }}><p>Loading authorization…</p></div></div>;
  }

  useEffect(() => {
    let active = true;
    setLesson(null);
    setLoadFailed(false);
    setAccessDenied(false);

    // Fail-closed authorization check before touching any lesson content.
    const access = canAccessLesson(levelId);
    if (!access.allowed) {
      setAccessDenied(true);
      setDenyReason(access.reason);
      return () => { active = false; };
    }

    // Validate lessonId genuinely belongs to the requested level (URL manipulation guard).
    if (!validateLessonForLevel(lessonId, levelId)) {
      setAccessDenied(true);
      setDenyReason("invalid-level");
      return () => { active = false; };
    }

    const entry = lessonManifest.find((item) => item.id === lessonId);
    if (!entry) {
      setLoadFailed(true);
      return () => { active = false; };
    }
    entry.load()
      .then((module) => { if (active) setLesson(module.default); })
      .catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [lessonId, levelId, permissionsVersion, canAccessLesson]);

  // Revocation: stop rendering, cancel pending loads, clear only the affected
  // temporary lesson session state, preserve permanent progress, show denial.
  useEffect(() => {
    if (!accessDenied) return;
    const teachingKey = `iq4u_teaching_${levelId}_${lessonId}`;
    const assessmentKey = `iq4u_assessment_${levelId}_${lessonId}`;
    const passcodeKey = `iq4u_passcode_${levelId}_${lessonId}`;
    try {
      sessionStorage.removeItem(teachingKey);
      sessionStorage.removeItem(assessmentKey);
      sessionStorage.removeItem(passcodeKey);
    } catch {}
  }, [accessDenied, levelId, lessonId]);

  if (accessDenied) {
    const message =
      denyReason === "permission-denied"
        ? "You are not authorized to access this lesson level."
        : denyReason === "invalid-level"
          ? "This lesson does not belong to the requested level."
          : "Lesson access is not available for your account.";
    return (
      <div className="page">
        <div className="card" style={{ marginTop: "24px", textAlign: "center" }}>
          <h3>Lesson access denied</h3>
          <p>{message}</p>
          <button className="btn" onClick={() => navigate("/", { replace: true })}>
            Return to dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!lesson && !loadFailed) {
    return <div className="page"><div className="card" style={{ marginTop: "24px", textAlign: "center" }}><p>Loading lesson...</p></div></div>;
  }
  if (loadFailed) {
    return <div className="page"><div className="card" style={{ marginTop: "24px", textAlign: "center" }}><h3>Lesson not found</h3><p>Could not open lesson ID: <strong>{lessonId || "(missing)"}</strong></p></div></div>;
  }
  return <ClassroomContent lesson={lesson} lessonId={lessonId} levelId={levelId} />;
}

function ClassroomContent({ lesson, lessonId, levelId }) {
  const { user, loading } = useAuth();

  /* ===== Multilingual (hooks must precede the auth early-return) ===== */
  const { preferredLang } = useLanguage();
  const { override: translation } = useTranslation(lesson?.meta?.id, preferredLang);
  /* Only user-supplied lesson content is localized. Shared Classroom UI
   * (navigation, labels, feedback, dialogs) always stays English. */
  const ui = getUiStrings("en");
  const lessonTitle =
    preferredLang !== "en" && translation?.meta?.title
      ? translation.meta.title
      : lesson?.meta?.title;

  /* ================= AUTH GUARD ================= */
  if (!loading && !user) {
    return (
      <div className="page">
        <div className="card" style={{ marginTop: "24px", textAlign: "center" }}>
          <p>Please login to continue.</p>
        </div>
      </div>
    );
  }

  /* ================= EXISTING ENGINE ================= */

  const navigate = useNavigate();

  if (!lessonId || !lesson) {
    return (
      <div className="page">
        <div className="card" style={{ marginTop: "24px", textAlign: "center" }}>
          <h3>Lesson not found</h3>
          <p>
            Could not open lesson ID: <strong>{lessonId || "(missing)"}</strong>
          </p>
        </div>
      </div>
    );
  }

  /* ===== Session Storage ===== */
  const STORAGE_KEY = `iq4u_assessment_${levelId}_${lessonId}`;
  const TEACHING_KEY = `iq4u_teaching_${levelId}_${lessonId}`;
  const PASSCODE_KEY = `iq4u_passcode_${levelId}_${lessonId}`;
  const savedTeachingRef = useRef(false);
  const savedAssessmentRef = useRef(false);
  const lastTeachingPageRef = useRef(null);

  const boardRef = useRef(null);
  const groundRef = useRef(null);

  /* ================= TEACHING ================= */
  const getSavedTeaching = () => {
    try {
      const raw = sessionStorage.getItem(TEACHING_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      return saved && typeof saved === "object" ? saved : null;
    } catch {
      return null;
    }
  };

  const initialTeaching = getSavedTeaching();
  const [pageIndex, setPageIndex] = useState(() => {
    if (typeof initialTeaching?.pageIndex === "number") {
      return initialTeaching.pageIndex;
    }
    return 0;
  });
  const teachingPages = lesson.teaching;
  const basePage = teachingPages[pageIndex];
  const resolvedPage = basePage
    ? resolveTeachingPage(basePage, translation?.teaching?.[basePage.id], preferredLang)
    : null;
  const page = resolvedPage?.page || basePage;
  const pageEffectiveLang = resolvedPage?.effectiveLang || "en";
  const pageIsFallback = resolvedPage?.isFallback || false;
  /* Teaching MCQ correctness feedback is shared UI → always English. */
  const pageUi = getUiStrings("en");

  const teachingQuestion = page?.teachingQuestion;
  const [selectedSquares, setSelectedSquares] = useState(() => {
    return Array.isArray(initialTeaching?.selectedSquares)
      ? initialTeaching.selectedSquares
      : [];
  });
  const [teachingValidation, setTeachingValidation] = useState(() => {
    if (typeof initialTeaching?.teachingValidation === "boolean") {
      return initialTeaching.teachingValidation;
    }
    if (initialTeaching?.teachingValidation === null) return null;
    return null;
  });
  const [teachingMcqAnswer, setTeachingMcqAnswer] = useState(() => {
    if (typeof initialTeaching?.teachingMcqAnswer === "string") {
      return initialTeaching.teachingMcqAnswer;
    }
    return "";
  });
  const [teachingPgnIndex, setTeachingPgnIndex] = useState(() => {
    if (typeof initialTeaching?.teachingPgnIndex === "number") {
      return initialTeaching.teachingPgnIndex;
    }
    return 0;
  });
  const [pageInput, setPageInput] = useState("");

  /* ================= ASSESSMENT ================= */
  const baseAssessmentQuestions = lesson.assessment || [];
  const resolvedAssessment = baseAssessmentQuestions.map((q) =>
    resolveAssessmentQuestion(q, translation?.assessment?.[q.id], preferredLang),
  );
  const assessmentQuestions = resolvedAssessment.map((r) => r.question);
  const totalQuestions = assessmentQuestions.length;
  const createEmptyAssessmentAnswer = () => ({
    answered: false,
    skipped: false,
    answer: null,
    locked: false,
    isCorrect: null
  });
  const normalizeAssessmentAnswers = (answers) =>
    assessmentQuestions.map((q, idx) => {
      const stored =
        answers?.[idx] && typeof answers[idx] === "object" ? answers[idx] : {};
      const merged = { ...createEmptyAssessmentAnswer(), ...stored };
      /* Migrate legacy text answers to stable option ids (unambiguous only). */
      if (q && q.type === "mcq" && normalizeBaseOptions(q.options).idBased) {
        if (merged.optionId == null && typeof merged.answer === "string") {
          const mapped = mapLegacyTextToOptionId(merged.answer, q.options);
          if (mapped != null) merged.optionId = mapped;
        }
      }
      return merged;
    });

  const getSavedAssessment = () => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      return saved && typeof saved === "object" ? saved : null;
    } catch {
      return null;
    }
  };

  const initialAssessment = getSavedAssessment();
  const hasCompletedSavedAttempt = initialAssessment?.status === "completed";
  const [assessmentStatus, setAssessmentStatus] = useState(() => {
    if (hasCompletedSavedAttempt) return "idle";
    if (initialAssessment?.status) return initialAssessment.status;
    return "idle";
  });
  // idle | confirm_start | in_progress | completed

  const [assessmentIndex, setAssessmentIndex] = useState(() => {
    if (hasCompletedSavedAttempt) return 0;
    if (typeof initialAssessment?.assessmentIndex === "number") {
      return initialAssessment.assessmentIndex;
    }
    return 0;
  });

  const [assessmentAnswers, setAssessmentAnswers] = useState(() => {
    if (hasCompletedSavedAttempt) {
      return normalizeAssessmentAnswers([]);
    }
    if (Array.isArray(initialAssessment?.assessmentAnswers)) {
      return normalizeAssessmentAnswers(initialAssessment.assessmentAnswers);
    }
    return normalizeAssessmentAnswers([]);
  });

  const [finalScore, setFinalScore] = useState(null);
  const [passed, setPassed] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [passcodeError, setPasscodeError] = useState("");
  const [passcodeOk, setPasscodeOk] = useState(false);

  const currentQuestion = assessmentQuestions[assessmentIndex];
  const currentResolved = resolvedAssessment[assessmentIndex];
  const currentEffectiveLang = currentResolved?.effectiveLang || "en";
  const currentIsFallback = currentResolved?.isFallback || false;
  /* Assessment correctness feedback / correct-answer label is shared UI → English. */
  const currentUi = getUiStrings("en");
  const currentAnswer =
    assessmentAnswers[assessmentIndex] || createEmptyAssessmentAnswer();

  const getChessInstanceForFen = (fen) => {
    if (typeof fen !== "string" || !fen.trim()) return null;

    try {
      return new Chess(fen);
    } catch {
      const parts = fen.trim().split(/\s+/);
      const boardPart = parts[0] || "";
      const restParts = parts.slice(1);
      const ranks = boardPart.split("/");
      if (ranks.length !== 8) return null;

      const expandRank = (rank) => {
        let result = [];
        for (const char of rank) {
          if (/\d/.test(char)) {
            result.push(...Array.from({ length: Number(char) }, () => "-"));
          } else {
            result.push(char);
          }
        }
        return result;
      };

      const injectPiece = (rank, index, piece) => {
        const expanded = expandRank(rank);
        if (index < 0 || index >= expanded.length) return rank;
        expanded[index] = piece;
        let compressed = "";
        let emptyCount = 0;
        for (const cell of expanded) {
          if (cell === "-") {
            emptyCount += 1;
          } else {
            if (emptyCount > 0) {
              compressed += String(emptyCount);
              emptyCount = 0;
            }
            compressed += cell;
          }
        }
        if (emptyCount > 0) {
          compressed += String(emptyCount);
        }
        return compressed;
      };

      const repairedRanks = ranks.map((rank, idx) => {
        if (idx === 0) return injectPiece(rank, 4, "k");
        if (idx === 7) return injectPiece(rank, 4, "K");
        return rank;
      });

      const repairedFen = `${repairedRanks.join("/")} ${restParts.join(" ")}`.trim();
      try {
        return new Chess(repairedFen);
      } catch {
        return null;
      }
    }
  };

  const getDefaultShapesForQuestion = (question) => {
    if (!question || question.type !== "mcq") return [];

    const shapes = {
      q31: [{ orig: "b2", dest: "g7", brush: "blue" }],
      q32: [{ orig: "d3", dest: "d7", brush: "blue" }],
      q33: [{ orig: "d3", dest: "d6", brush: "blue" }],
      q34: [{ orig: "d3", dest: "d6", brush: "blue" }],
      q35: [{ orig: "g3", dest: "d6", brush: "blue" }]
    };

    return shapes[question.id] || [];
  };

  const normalizeSanMove = (answer, fen = currentQuestion?.fen) => {
    if (answer == null) return "";

    const value = String(answer).trim();
    if (!value) return "";

    const coordinateMatch = value.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
    if (coordinateMatch) {
      const chess = getChessInstanceForFen(fen);
      try {
        const move = chess?.move({
          from: coordinateMatch[1].toLowerCase(),
          to: coordinateMatch[2].toLowerCase(),
          promotion: (coordinateMatch[3] || "q").toLowerCase()
        });
        if (move) return move.san;
      } catch {
        // Leave invalid or legacy coordinate answers unchanged so they cannot
        // accidentally match an expected move by destination alone.
      }
    }

    return value;
  };
  const isTeachingQuestionPage =
    assessmentStatus === "idle" && Boolean(teachingQuestion) && teachingQuestion?.type !== "pgn-sequence";
  const canSubmitTeaching = !isTeachingQuestionPage
    ? true
    : teachingQuestion?.type === "square-selection"
      ? selectedSquares.length > 0
      : teachingQuestion?.type === "mcq"
        ? Boolean(teachingMcqAnswer)
        : true;
  const canAdvanceTeaching = !isTeachingQuestionPage || teachingValidation !== null;
  const canAdvanceAssessment =
    assessmentStatus !== "in_progress" || currentAnswer.locked;

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(PASSCODE_KEY);
      if (saved === "ok") {
        setPasscodeOk(true);
      } else {
        setPasscodeOk(false);
      }
    } catch {
      setPasscodeOk(false);
    }
  }, [PASSCODE_KEY]);

  /* ===== Assessment Persist ===== */
  useEffect(() => {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          schemaVersion: 2,
          status: assessmentStatus,
          assessmentIndex,
          assessmentAnswers
        })
      );
    } catch {
      // intentionally silent (QA hardening)
    }
  }, [assessmentStatus, assessmentIndex, assessmentAnswers, STORAGE_KEY]);

  /* ===== Teaching Persist ===== */
  useEffect(() => {
    if (assessmentStatus !== "idle") return;
    try {
      sessionStorage.setItem(
        TEACHING_KEY,
        JSON.stringify({
          pageIndex,
          selectedSquares,
          teachingValidation,
          teachingMcqAnswer,
          teachingPgnIndex
        })
      );
    } catch {
      // intentionally silent (QA hardening)
    }
  }, [
    assessmentStatus,
    pageIndex,
    selectedSquares,
    teachingValidation,
    teachingMcqAnswer,
    teachingPgnIndex,
    TEACHING_KEY
  ]);

  /* ===== Restore Teaching ===== */
  useEffect(() => {
    if (!lesson?.teaching?.length) return;
    try {
      const raw = sessionStorage.getItem(TEACHING_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.pageIndex === "number") {
        const safeIndex = Math.min(Math.max(saved.pageIndex, 0), lesson.teaching.length - 1);
        setPageIndex(safeIndex);
        savedTeachingRef.current = true;
      }
      if (Array.isArray(saved.selectedSquares)) {
        setSelectedSquares(saved.selectedSquares);
        savedTeachingRef.current = true;
      }
      if (typeof saved.teachingValidation === "boolean" || saved.teachingValidation === null) {
        setTeachingValidation(saved.teachingValidation);
        savedTeachingRef.current = true;
      }
      if (typeof saved.teachingMcqAnswer === "string") {
        let value = saved.teachingMcqAnswer;
        const savedPage =
          typeof saved.pageIndex === "number"
            ? lesson.teaching[
                Math.min(Math.max(saved.pageIndex, 0), lesson.teaching.length - 1)
              ]
            : null;
        const tq = savedPage?.teachingQuestion;
        if (tq && tq.type === "mcq" && normalizeBaseOptions(tq.options).idBased) {
          const mapped = mapLegacyTextToOptionId(value, tq.options);
          if (mapped != null) value = mapped;
        }
        setTeachingMcqAnswer(value);
        savedTeachingRef.current = true;
      }
      if (typeof saved.teachingPgnIndex === "number") {
        setTeachingPgnIndex(saved.teachingPgnIndex);
        savedTeachingRef.current = true;
      }
    } catch {
      // ignore bad data
    }
  }, [TEACHING_KEY, lesson?.teaching?.length]);

  /* ===== Restore Assessment ===== */
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;
      if (saved.status === "completed") {
        sessionStorage.removeItem(STORAGE_KEY);
        sessionStorage.removeItem(TEACHING_KEY);
        setAssessmentStatus("idle");
        setAssessmentIndex(0);
        setAssessmentAnswers(normalizeAssessmentAnswers([]));
        setPageIndex(0);
        setSelectedSquares([]);
        setTeachingValidation(null);
        setTeachingMcqAnswer("");
        setTeachingPgnIndex(0);
        setShowResult(false);
        setFinalScore(null);
        setPassed(null);
        return;
      }
      if (saved.status) {
        setAssessmentStatus(saved.status);
        savedAssessmentRef.current = true;
      }
      if (typeof saved.assessmentIndex === "number") {
        const safeIndex = Math.min(
          Math.max(saved.assessmentIndex, 0),
          Math.max(assessmentQuestions.length - 1, 0)
        );
        setAssessmentIndex(safeIndex);
        savedAssessmentRef.current = true;
      }
      if (Array.isArray(saved.assessmentAnswers)) {
        setAssessmentAnswers(normalizeAssessmentAnswers(saved.assessmentAnswers));
        savedAssessmentRef.current = true;
      }
    } catch {
      // ignore bad data
    }
  }, [STORAGE_KEY, assessmentQuestions.length]);

  /* ================= BOARD INIT ================= */
  const initBoard = (fen, lastMove = null) => {
    groundRef.current?.destroy?.();

    const safeFen =
      typeof fen === "string" && fen.trim()
        ? fen
        : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

    const isTeachingSquareSelection =
      assessmentStatus === "idle" &&
      teachingQuestion?.type === "square-selection";
    const isTeachingPgnSequence =
      assessmentStatus === "idle" &&
      teachingQuestion?.type === "pgn-sequence";
    const isAssessmentSquareSelection =
      assessmentStatus === "in_progress" &&
      currentQuestion?.type === "square-selection";
    const isAssessmentPgn =
      assessmentStatus === "in_progress" && currentQuestion?.type === "pgn";
    const disableMoves =
      isTeachingSquareSelection || isTeachingPgnSequence || isAssessmentSquareSelection;
    const chess = isAssessmentPgn ? getChessInstanceForFen(safeFen) : null;
    const legalDests = new Map();
    if (chess) {
      chess.moves({ verbose: true }).forEach((move) => {
        const destinations = legalDests.get(move.from) || [];
        destinations.push(move.to);
        legalDests.set(move.from, destinations);
      });
    }
    const sideToMove = safeFen.split(/\s+/)[1] === "b" ? "black" : "white";
    const boardShapes =
      assessmentStatus === "idle"
        ? page?.shapes || getDefaultShapesForQuestion(currentQuestion)
        : currentQuestion?.shapes || getDefaultShapesForQuestion(currentQuestion);

    groundRef.current = Chessground(boardRef.current, {
      fen: safeFen,
      turnColor: sideToMove,
      lastMove: Array.isArray(lastMove) ? lastMove : undefined,
      draggable: { enabled: true },
      selectable: { enabled: true },
      movable: isAssessmentPgn
        ? { free: false, color: sideToMove, dests: legalDests }
        : { free: !disableMoves, color: "both" },
      drawable: {
        enabled: true,
        visible: true,
        shapes: boardShapes
      },
      events: {
        move: (from, to) => {
          if (
            assessmentStatus === "in_progress" &&
            currentQuestion?.type === "pgn" &&
            !currentAnswer.locked
          ) {
            const chess = getChessInstanceForFen(currentQuestion.fen);
            let move;
            try {
              move = chess?.move({ from, to, promotion: "q" });
            } catch {
              move = null;
            }
            if (!move) {
              groundRef.current?.set({ fen: currentQuestion.fen });
              return;
            }
            setAssessmentAnswers((prev) => {
              const next = [...prev];
              next[assessmentIndex] = {
                ...next[assessmentIndex],
                answered: true,
                answer: move.san
              };
              return next;
            });
          }
        },
        select: (sq) => {
          if (
            assessmentStatus === "idle" &&
            teachingQuestion?.type === "square-selection"
          ) {
            setSelectedSquares((prev) =>
              prev.includes(sq)
                ? prev.filter((s) => s !== sq)
                : [...prev, sq]
            );
          }

          if (
            assessmentStatus === "in_progress" &&
            currentQuestion?.type === "square-selection" &&
            !currentAnswer.locked
          ) {
            setAssessmentAnswers((prev) => {
              const next = [...prev];
              const cur = next[assessmentIndex].answer || [];
              next[assessmentIndex] = {
                ...next[assessmentIndex],
                answered: true,
                answer: cur.includes(sq)
                  ? cur.filter((s) => s !== sq)
                  : [...cur, sq]
              };
              return next;
            });
          }
        }
      }
    });
  };

  const getTeachingPgnPosition = () => {
    if (teachingQuestion?.type !== "pgn-sequence") {
      return { fen: page?.fen, lastMove: null, maxIndex: 0 };
    }

    const moves = Array.isArray(teachingQuestion.moves)
      ? teachingQuestion.moves
      : [];
    const maxIndex = moves.length;
    const safeIndex = Math.max(0, Math.min(teachingPgnIndex, maxIndex));
    const chess = new Chess(page?.fen);
    let lastMove = null;

    for (let i = 0; i < safeIndex; i += 1) {
      const mv = moves[i];
      if (!mv) break;

      let res = null;
      try {
        if (typeof mv === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(mv)) {
          res = chess.move({
            from: mv.slice(0, 2),
            to: mv.slice(2, 4),
            promotion: mv[4] || undefined
          });
        } else if (typeof mv === "string") {
          res = chess.move(mv);
        }
      } catch {
        res = null;
      }

      if (!res) break;
      lastMove = [res.from, res.to];
    }

    return { fen: chess.fen(), lastMove, maxIndex };
  };

  /* ================= BOARD EFFECT ================= */
  useEffect(() => {
    if (!boardRef.current) return;

    if (assessmentStatus === "idle" && page) {
      const pageChanged = lastTeachingPageRef.current !== pageIndex;
      if (teachingQuestion?.type === "pgn-sequence") {
        const { fen, lastMove } = getTeachingPgnPosition();
        initBoard(fen, lastMove);
      } else {
        initBoard(page.fen);
      }
      if (savedTeachingRef.current) {
        savedTeachingRef.current = false;
      } else if (pageChanged) {
        setSelectedSquares([]);
        setTeachingValidation(null);
        setTeachingMcqAnswer("");
        setTeachingPgnIndex(0);
      }
      lastTeachingPageRef.current = pageIndex;
    }

    if (
      (assessmentStatus === "in_progress" ||
        assessmentStatus === "confirm_start") &&
      currentQuestion
    ) {
      initBoard(currentQuestion.fen);
    }
    if (
      (assessmentStatus === "in_progress" ||
        assessmentStatus === "confirm_start") &&
      !currentQuestion &&
      page
    ) {
      initBoard(page.fen);
    }
  }, [pageIndex, assessmentStatus, assessmentIndex, teachingPgnIndex, currentAnswer.answer]);

  useEffect(() => {
    if (totalQuestions === 0 && assessmentStatus !== "idle") {
      setAssessmentStatus("idle");
      setAssessmentIndex(0);
    }
  }, [totalQuestions, assessmentStatus]);

  useEffect(() => {
    // If teaching pages were added later, avoid getting stuck on old confirm/start state.
    if (
      assessmentStatus === "confirm_start" &&
      pageIndex < Math.max(teachingPages.length - 1, 0)
    ) {
      setAssessmentStatus("idle");
    }
  }, [assessmentStatus, pageIndex, teachingPages.length]);

  useEffect(() => {
    if (assessmentStatus !== "idle") return;
    if (teachingQuestion?.type !== "pgn-sequence") return;

    const moves = Array.isArray(teachingQuestion.moves)
      ? teachingQuestion.moves
      : [];
    const maxIndex = moves.length;

    const onKeyDown = (e) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setTeachingPgnIndex((prev) => Math.min(prev + 1, maxIndex));
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setTeachingPgnIndex((prev) => Math.max(prev - 1, 0));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [assessmentStatus, teachingQuestion, teachingQuestion?.type, pageIndex]);

  /* ================= TEACHING VALIDATION ================= */
  const validateTeaching = () => {
    if (!teachingQuestion) return;
    if (teachingQuestion.type === "square-selection") {
      if (!Array.isArray(teachingQuestion.correctSquares)) return;
      const correct = teachingQuestion.correctSquares
        .slice()
        .sort()
        .join(",");
      const selected = selectedSquares.slice().sort().join(",");
      setTeachingValidation(correct === selected);
      return;
    }
    if (teachingQuestion.type === "mcq") {
      if (!teachingMcqAnswer) return;
      if (normalizeBaseOptions(teachingQuestion.options).idBased) {
        setTeachingValidation(isMcqCorrectById(teachingMcqAnswer, teachingQuestion.correctOptionId));
      } else {
        setTeachingValidation(teachingMcqAnswer === teachingQuestion.correctAnswer);
      }
    }
  };

  /* ================= ASSESSMENT SUBMIT ================= */
  const submitAssessment = () => {
    if (!currentAnswer.answered || currentAnswer.locked) return;

    let isCorrect = false;

    if (currentQuestion.type === "mcq") {
      if (normalizeBaseOptions(currentQuestion.options).idBased) {
        isCorrect = isMcqCorrectById(currentAnswer.optionId, currentQuestion.correctOptionId);
      } else {
        isCorrect = currentAnswer.answer === currentQuestion.correctAnswer;
      }
    }

    if (currentQuestion.type === "square-selection") {
      const a = (currentAnswer.answer || []).slice().sort().join(",");
      const c = currentQuestion.correctSquares.slice().sort().join(",");
      isCorrect = a === c;
    }

    if (currentQuestion.type === "pgn") {
      const expected = (currentQuestion.correctMoves || [])
        .map((move) => normalizeSanMove(move, currentQuestion.fen))
        .filter(Boolean);
      const actual = normalizeSanMove(currentAnswer.answer, currentQuestion.fen);
      isCorrect = expected.includes(actual);
    }

    const nextAnswers = [...assessmentAnswers];
    nextAnswers[assessmentIndex] = {
      ...nextAnswers[assessmentIndex],
      locked: true,
      isCorrect
    };
    setAssessmentAnswers(nextAnswers);

    // Final question should complete on Submit so progress is always saved.
    if (assessmentIndex === totalQuestions - 1) {
      completeAssessment(nextAnswers);
    }
  };

  /* ================= NEXT / COMPLETE ================= */
  const nextAssessment = () => {
    setAssessmentAnswers((prev) => {
      const next = [...prev];
      if (!next[assessmentIndex].answered) {
        next[assessmentIndex] = {
          ...next[assessmentIndex],
          skipped: true,
          locked: true,
          isCorrect: false
        };
      }
      return next;
    });

    if (assessmentIndex < totalQuestions - 1) {
      setAssessmentIndex((i) => i + 1);
    } else {
      completeAssessment();
    }
  };

  const completeAssessment = async (answersSnapshot = assessmentAnswers) => {
    let correctCount = 0;
    answersSnapshot.forEach((a) => {
      if (a.isCorrect) correctCount += 1;
    });

    const percentage = Math.round(
      (correctCount / totalQuestions) * 100
    );

    setFinalScore(percentage);
    const passStatus = percentage >= 60;
    setPassed(passStatus);
    setAssessmentStatus("completed");
    setShowResult(true);

    if (user) {
      const progressEntry = {
        lessonTitle: lesson?.meta?.title || lessonId,
        score: percentage,
        completed: passStatus,
        status: passStatus ? "passed" : "failed",
        updatedAt: Date.now()
      };

      // Always keep a local fallback so dashboard can render immediately.
      try {
        const cacheKey = `iq4u_progress_cache_${user.uid}`;
        const raw = localStorage.getItem(cacheKey);
        const cache = raw ? JSON.parse(raw) : {};
        if (!cache[levelId] || typeof cache[levelId] !== "object") {
          cache[levelId] = {};
        }
        cache[levelId][lessonId] = progressEntry;
        localStorage.setItem(cacheKey, JSON.stringify(cache));
      } catch {
        // ignore local cache failures
      }

      try {
        await saveLessonProgress({
          uid: user.uid,
          levelId,
          lessonId,
          ...progressEntry
        });
      } catch (err) {
        console.warn("saveLessonProgress failed", err?.code || err);
      }
    }
  };

  const getAssessmentCorrectAnswerText = (question) => {
    if (!question) return "-";
    if (question.type === "mcq") {
      if (normalizeBaseOptions(question.options).idBased) {
        const correct = (question.options || []).find(
          (o) => String(o.id) === String(question.correctOptionId),
        );
        return correct?.label || "-";
      }
      return question.correctAnswer || "-";
    }
    if (question.type === "square-selection") {
      return Array.isArray(question.correctSquares)
        ? question.correctSquares.join(", ")
        : "-";
    }
    if (question.type === "pgn") {
      if (!Array.isArray(question.correctMoves)) return "-";
      return question.correctMoves
        .map((mv) => normalizeSanMove(mv, question.fen))
        .filter(Boolean)
        .join(", ");
    }
    return "-";
  };

  const handlePrevious = () => {
    if (assessmentStatus === "completed") return;

    if (assessmentStatus === "idle") {
      setPageIndex((i) => Math.max(i - 1, 0));
      return;
    }

    if (assessmentStatus === "confirm_start") {
      setAssessmentStatus("idle");
      return;
    }

    if (assessmentIndex === 0) {
      setAssessmentStatus("idle");
      return;
    }

    setAssessmentIndex((i) => Math.max(i - 1, 0));
  };

  /* ================= RENDER ================= */
  return (
    <div className="page classroom-page">
      {lesson?.meta?.passcode && !passcodeOk && (
        <div className="card" style={{ marginTop: "24px", textAlign: "center" }}>
          <h3>{ui.enterPasscodeTitle}</h3>
          <p>{ui.passcodeLockedBody}</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <input
              type="password"
              placeholder={ui.passcodePlaceholder}
              value={passcodeInput}
              onChange={(e) => {
                setPasscodeInput(e.target.value);
                setPasscodeError("");
              }}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />
            <button
              className="btn"
              onClick={() => {
                if (passcodeInput === lesson.meta.passcode) {
                  try {
                    sessionStorage.setItem(PASSCODE_KEY, "ok");
                  } catch {}
                  setPasscodeOk(true);
                  setPasscodeError("");
                } else {
                  setPasscodeError(ui.incorrectPasscode);
                }
              }}
            >
              {ui.unlock}
            </button>
          </div>
          {passcodeError && (
            <p style={{ color: "#c0392b", marginTop: 8 }}>{passcodeError}</p>
          )}
        </div>
      )}

      <div className="classroom-header">
        {assessmentStatus === "idle" && lessonTitle}
        {assessmentStatus === "confirm_start" && ui.practice}
        {assessmentStatus === "in_progress" &&
          ui.questionProgress
            .replace("{current}", String(assessmentIndex + 1))
            .replace("{total}", String(totalQuestions))}
        {assessmentStatus === "completed" && ui.result}
      </div>

      <div className="classroom-body">
        <div className="card board-panel" style={{ paddingBottom: 24 }}>
      <ClassroomTouchAnnotations boardRef={boardRef} groundRef={groundRef} />
      <div ref={boardRef} className="chessboard-container" />
        </div>

        <div className="card content-panel" style={{ paddingBottom: 24 }}>
          {lesson?.meta?.passcode && !passcodeOk ? (
            <p>{ui.pleaseUnlock}</p>
          ) : (
            <>
              {assessmentStatus === "confirm_start" && (
                <>
                  <h3>{ui.practiceAboutTitle}</h3>
                  <p>{ui.practiceAboutBody}</p>
                  <div style={{ display: "flex", gap: 12 }}>
                    <button
                      className="btn"
                      onClick={() => setAssessmentStatus("idle")}
                    >
                      {ui.cancel}
                    </button>
                    <button
                      className="btn"
                      onClick={() => setAssessmentStatus("in_progress")}
                    >
                      {ui.startPractice}
                    </button>
                  </div>
                </>
              )}

              {assessmentStatus === "idle" && page && (
                <>
                  <h3>{page.title}</h3>
                  {page.content.split(/(\[\[TABLE_\d+\]\])/g).map((segment, segmentIndex) => {
                    const tableMatch = segment.match(/^\[\[TABLE_(\d+)\]\]$/);
                    if (!tableMatch) return segment ? <p key={segmentIndex}>{segment}</p> : null;

                    const table = page.tables?.[Number(tableMatch[1])];
                    if (!table) return null;

                    return (
                      <table className="teaching-data-table" key={segmentIndex}>
                        <thead>
                          <tr>
                            {table.headers.map((header) => <th key={header}>{header}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {table.rows.map((row, rowIndex) => (
                            <tr key={rowIndex}>
                              {row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    );
                  })}

                  {teachingQuestion?.type === "mcq" && (
                    <div className="teaching-mcq">
                      <p className="teaching-question-text">
                        {teachingQuestion.question}
                      </p>
                      {(teachingQuestion.options || []).map((opt, idx) => {
                        const idBased = normalizeBaseOptions(teachingQuestion.options).idBased;
                        const value = idBased ? String(opt.id) : opt;
                        const label = idBased ? opt.label : opt;
                        return (
                          <label
                            key={value}
                            className="teaching-option"
                            style={{ display: "block" }}
                          >
                            <input
                              type="radio"
                              name={`teaching-mcq-${page.id}`}
                              checked={teachingMcqAnswer === value}
                              onChange={() => {
                                setTeachingMcqAnswer(value);
                                setTeachingValidation(null);
                              }}
                            />
                            {`${idx + 1}. ${label}`}
                          </label>
                        );
                      })}

                      {teachingValidation !== null && (
                        <p
                          style={{
                            fontWeight: 600,
                            color: teachingValidation ? "#27ae60" : "#c0392b"
                          }}
                        >
                          {teachingValidation ? pageUi.correct : pageUi.incorrect}
                        </p>
                      )}
                    </div>
                  )}

                  {teachingQuestion?.type === "square-selection" && (
                    <>
                      {teachingQuestion.question && (
                        <p className="teaching-question-text">
                          {teachingQuestion.question}
                        </p>
                      )}
                      <p>
                        <strong>{pageUi.selectedSquares}</strong>{" "}
                        {selectedSquares.join(", ") || pageUi.none}
                      </p>

                      {teachingValidation !== null && (
                        <>
                          <p
                            style={{
                              fontWeight: 600,
                              color: teachingValidation ? "#27ae60" : "#c0392b"
                            }}
                          >
                            {teachingValidation ? pageUi.correct : pageUi.incorrect}
                          </p>
                          {Array.isArray(teachingQuestion.correctSquares) && (
                            <p>
                              <strong>{pageUi.correctSquares}</strong>{" "}
                              {teachingQuestion.correctSquares.join(", ")}
                            </p>
                          )}
                        </>
                      )}
                    </>
                  )}

                  {teachingQuestion?.type === "pgn-sequence" && (
                    <>
                      {teachingQuestion.question && (
                        <p className="teaching-question-text">
                          {teachingQuestion.question}
                        </p>
                      )}
                      <p>
                        {pageUi.useKeyboardArrows}
                      </p>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          className="btn"
                          onClick={() => setTeachingPgnIndex((prev) => Math.max(prev - 1, 0))}
                        >
                          {pageUi.prevMove}
                        </button>
                        <button
                          className="btn"
                          onClick={() =>
                            setTeachingPgnIndex((prev) =>
                              Math.min(
                                prev + 1,
                                Array.isArray(teachingQuestion.moves)
                                  ? teachingQuestion.moves.length
                                  : 0
                              )
                            )
                          }
                        >
                          {pageUi.nextMove}
                        </button>
                        <button
                          className="btn"
                          onClick={() => setTeachingPgnIndex(0)}
                        >
                          {pageUi.reset}
                        </button>
                      </div>
                      <p>
                        <strong>{pageUi.move}</strong>{" "}
                        {Math.min(
                          Math.max(teachingPgnIndex, 0),
                          Array.isArray(teachingQuestion.moves)
                            ? teachingQuestion.moves.length
                            : 0
                        )}{" "}
                        /{" "}
                        {Array.isArray(teachingQuestion.moves)
                          ? teachingQuestion.moves.length
                          : 0}
                      </p>
                    </>
                  )}
                </>
              )}

              {assessmentStatus === "in_progress" && currentQuestion && (
                <>
                  <h3>{currentQuestion.question}</h3>

                  {currentQuestion.type === "mcq" &&
                    currentQuestion.options.map((opt, idx) => {
                      const idBased = normalizeBaseOptions(currentQuestion.options).idBased;
                      const value = idBased ? String(opt.id) : opt;
                      const label = idBased ? opt.label : opt;
                      const checked = idBased
                        ? currentAnswer.optionId != null
                          ? String(currentAnswer.optionId) === value
                          : currentAnswer.answer === label
                        : currentAnswer.answer === opt;
                      return (
                        <label key={value} style={{ display: "block" }}>
                          <input
                            type="radio"
                            disabled={currentAnswer.locked}
                            checked={checked}
                            onChange={() =>
                              setAssessmentAnswers((prev) => {
                                const next = [...prev];
                                next[assessmentIndex] = {
                                  ...next[assessmentIndex],
                                  answered: true,
                                  answer: idBased ? label : opt,
                                  ...(idBased ? { optionId: value } : {})
                                };
                                return next;
                              })
                            }
                          />
                          {label}
                        </label>
                      );
                    })}

                  {currentQuestion.type === "square-selection" && (
                    <>
                      <p>
                        <strong>{currentUi.selectedSquares}</strong>{" "}
                        {(currentAnswer.answer || []).join(", ") || currentUi.none}
                      </p>
                    </>
                  )}

                  {currentQuestion.type === "pgn" && (
                    <p>
                      <strong>{currentUi.movePlayed}</strong>{" "}
                      {normalizeSanMove(currentAnswer.answer, currentQuestion.fen) || currentUi.none}
                    </p>
                  )}

                  {currentAnswer.locked && (
                    <>
                      <p
                        style={{
                          marginTop: 12,
                          fontWeight: 600,
                          color: currentAnswer.isCorrect
                            ? "#27ae60"
                            : "#c0392b"
                        }}
                      >
                        {currentAnswer.isCorrect ? currentUi.correct : currentUi.incorrect}
                      </p>
                      <p>
                        <strong>{currentUi.correctAnswer}</strong>{" "}
                        {getAssessmentCorrectAnswerText(currentQuestion)}
                      </p>
                    </>
                  )}
                </>
              )}

              {assessmentStatus === "completed" && showResult && (
                <>
                  <h2>{ui.resultTitle}</h2>
                  <p>
                    {ui.score} <strong>{finalScore}%</strong>
                  </p>
                  <p>
                    {ui.status} <strong>{passed ? ui.pass : ui.fail}</strong>
                  </p>
                  <button
                    className="btn"
                    onClick={() => navigate("/")}
                  >
                    {ui.backToLessons}
                  </button>
                </>
              )}

              {assessmentStatus === "completed" && !showResult && (
                <h3>
                  {ui.finalScore} {finalScore}% ({passed ? ui.pass : ui.fail})
                </h3>
              )}
            </>
          )}
        </div>
      </div>

      <div className="classroom-footer">
        <button
          className="btn"
          disabled={assessmentStatus === "completed"}
          onClick={handlePrevious}
        >
          {ui.previous}
        </button>

        <button
          className="btn"
          disabled={
            assessmentStatus === "confirm_start" ||
            assessmentStatus === "completed" ||
            (assessmentStatus === "idle"
              ? !canSubmitTeaching
              : !currentAnswer.answered || currentAnswer.locked)
          }
          onClick={
            assessmentStatus === "idle"
              ? validateTeaching
              : submitAssessment
          }
        >
          {ui.submit}
        </button>

        <button
          className="btn"
          disabled={
            assessmentStatus === "confirm_start" ||
            assessmentStatus === "completed" ||
            (assessmentStatus === "idle"
              ? !canAdvanceTeaching
              : assessmentStatus === "in_progress"
                ? !canAdvanceAssessment
                : false)
          }
          onClick={
            assessmentStatus === "idle"
              ? () =>
                  pageIndex === teachingPages.length - 1
                    ? totalQuestions > 0
                      ? setAssessmentStatus("confirm_start")
                      : setPageIndex((i) => i)
                    : setPageIndex((i) => i + 1)
              : nextAssessment
          }
        >
          {ui.next}
        </button>

        {assessmentStatus === "idle" && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12 }}>
              {ui.page} {pageIndex + 1} / {teachingPages.length}
            </span>
            <input
              type="number"
              min={1}
              max={teachingPages.length}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              placeholder={ui.goToPlaceholder}
              style={{ width: 80, padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />
            <button
              className="btn"
              onClick={() => {
                const val = Number(pageInput);
                if (!Number.isFinite(val)) return;
                const idx = Math.min(Math.max(val - 1, 0), teachingPages.length - 1);
                setPageIndex(idx);
                setPageInput("");
              }}
            >
              {ui.go}
            </button>
          </div>
        )}

        <LanguageControl
          effectiveLang={assessmentStatus === "idle" ? pageEffectiveLang : currentEffectiveLang}
          isFallback={assessmentStatus === "idle" ? pageIsFallback : currentIsFallback}
        />
      </div>
    </div>
  );
}

function ClassroomTouchAnnotations({ boardRef, groundRef }) {
  const drawingsRef = useRef([]);
  usePlayTouchAnnotations({ boardRef, groundRef, drawingsRef, userUid: "classroom-local" });
  return null;
}
