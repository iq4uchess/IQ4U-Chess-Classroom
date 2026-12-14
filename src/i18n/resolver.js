/* Pure multilingual resolver: allowlist merge + whole-unit English fallback.
 * No React / browser APIs. Never mutates the canonical (English) lesson object.
 *
 * Override (translation module) shape:
 * {
 *   meta: { title },
 *   teaching: { [pageId]: { title?, content?, tables?, teachingQuestion?: { question?, options? } } },
 *   assessment: { [questionId]: { question?, options?, explanation? } }
 * }
 * `options` may be a map { [optionId]: label } or an array of { id, label }.
 */

export const TRANSLATABLE_FIELDS = Object.freeze({
  meta: ["title"],
  teachingPage: ["title", "content", "tables", "teachingQuestion"],
  teachingQuestion: ["question", "options"],
  assessmentQuestion: ["question", "options", "explanation", "feedback"],
});

export const NON_TRANSLATABLE_FIELDS = Object.freeze([
  "id",
  "type",
  "fen",
  "pgn",
  "moves",
  "shapes",
  "correctOptionId",
  "correctAnswer",
  "correctSquares",
  "correctMoves",
  "passcode",
  "order",
  "level",
]);

const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;

function extractTableTokens(content) {
  const tokens = new Set();
  if (typeof content !== "string") return tokens;
  const re = /\[\[TABLE_(\d+)\]\]/g;
  let m;
  while ((m = re.exec(content))) tokens.add(Number(m[1]));
  return tokens;
}

/* Normalize base options → { idBased, order, labelById }. */
export function normalizeBaseOptions(options) {
  if (!Array.isArray(options) || options.length === 0) {
    return { idBased: false, order: [], labelById: new Map() };
  }
  const idBased = options.every((o) => o && typeof o === "object" && "id" in o);
  if (idBased) {
    const order = options.map((o) => String(o.id));
    const labelById = new Map(options.map((o) => [String(o.id), o.label]));
    return { idBased, order, labelById };
  }
  return { idBased: false, order: options.map((_, i) => String(i)), labelById: new Map() };
}

/* Normalize override options → Map(id → label) (null if unusable). */
function normalizeOverrideOptions(options) {
  if (!options) return new Map();
  if (Array.isArray(options)) {
    const map = new Map();
    for (const o of options) {
      if (o && typeof o === "object" && "id" in o) map.set(String(o.id), o.label);
    }
    return map;
  }
  if (typeof options === "object") {
    const map = new Map();
    for (const [k, v] of Object.entries(options)) map.set(String(k), v);
    return map;
  }
  return new Map();
}

function resolveTables(baseTables, overrideTables) {
  /* Returns merged tables array or null if incomplete/invalid. */
  if (!Array.isArray(baseTables) || baseTables.length === 0) return [];
  if (!overrideTables) return null;
  const out = [];
  for (let i = 0; i < baseTables.length; i += 1) {
    const base = baseTables[i];
    const ov = overrideTables[i];
    if (!ov || !Array.isArray(ov.headers) || !Array.isArray(ov.rows)) return null;
    if (ov.headers.length !== base.headers.length) return null;
    if (ov.rows.length !== base.rows.length) return null;
    const headers = [];
    for (let h = 0; h < base.headers.length; h += 1) {
      if (!isNonEmptyString(ov.headers[h])) return null;
      headers.push(ov.headers[h]);
    }
    const rows = [];
    for (let r = 0; r < base.rows.length; r += 1) {
      if (ov.rows[r].length !== base.rows[r].length) return null;
      const row = [];
      for (let c = 0; c < base.rows[r].length; c += 1) {
        if (!isNonEmptyString(ov.rows[r][c])) return null;
        row.push(ov.rows[r][c]);
      }
      rows.push(row);
    }
    out.push({ headers, rows });
  }
  return out;
}

function teachingQuestionComplete(base, ov) {
  if (!base) return true; /* no question → nothing to translate */
  if (!ov || !isNonEmptyString(ov.question)) return false;
  if (base.type === "mcq") {
    const baseOpts = normalizeBaseOptions(base.options);
    if (!baseOpts.idBased) return false; /* legacy MCQ is English-only */
    const ovLabels = normalizeOverrideOptions(ov.options);
    for (const id of baseOpts.order) {
      if (!isNonEmptyString(ovLabels.get(id))) return false;
    }
    return true;
  }
  return true; /* square-selection / pgn-sequence: question text only */
}

export function isCompleteTeachingPage(base, override) {
  if (!override || typeof override !== "object") return false;
  if (isNonEmptyString(base.title) && !isNonEmptyString(override.title)) return false;
  if (isNonEmptyString(base.content)) {
    if (!isNonEmptyString(override.content)) return false;
    /* structural token parity */
    const baseTokens = extractTableTokens(base.content);
    const ovTokens = extractTableTokens(override.content);
    if (baseTokens.size !== ovTokens.size) return false;
    for (const t of baseTokens) if (!ovTokens.has(t)) return false;
  }
  /* tables */
  if (Array.isArray(base.tables) && base.tables.length) {
    const merged = resolveTables(base.tables, override.tables);
    if (merged === null) return false;
  }
  if (!teachingQuestionComplete(base.teachingQuestion, override.teachingQuestion)) return false;
  return true;
}

function mergeTeachingQuestion(base, ov) {
  if (!base) return base;
  const next = { ...base, question: ov.question };
  if (base.type === "mcq" && normalizeBaseOptions(base.options).idBased) {
    const labels = normalizeOverrideOptions(ov.options);
    next.options = base.options.map((o) => ({ id: String(o.id), label: labels.get(String(o.id)) }));
  }
  return next;
}

export function mergeTeachingPage(base, override) {
  const next = { ...base };
  if (isNonEmptyString(override.title)) next.title = override.title;
  if (isNonEmptyString(override.content)) next.content = override.content;
  if (Array.isArray(base.tables) && base.tables.length && override.tables) {
    const merged = resolveTables(base.tables, override.tables);
    if (merged) next.tables = merged;
  }
  if (base.teachingQuestion && override.teachingQuestion) {
    next.teachingQuestion = mergeTeachingQuestion(base.teachingQuestion, override.teachingQuestion);
  }
  return next;
}

export function resolveTeachingPage(base, override, preferredLang) {
  if (preferredLang === "en") return { page: base, effectiveLang: "en", isFallback: false };
  if (!override || !isCompleteTeachingPage(base, override)) {
    return { page: base, effectiveLang: "en", isFallback: true };
  }
  return { page: mergeTeachingPage(base, override), effectiveLang: preferredLang, isFallback: false };
}

export function isCompleteAssessmentQuestion(base, override) {
  if (!override || typeof override !== "object") return false;
  if (!isNonEmptyString(override.question)) return false;
  if (base.type === "mcq") {
    const baseOpts = normalizeBaseOptions(base.options);
    if (!baseOpts.idBased) return false; /* legacy MCQ is English-only */
    const labels = normalizeOverrideOptions(override.options);
    for (const id of baseOpts.order) {
      if (!isNonEmptyString(labels.get(id))) return false;
    }
  }
  if (isNonEmptyString(base.explanation) && !isNonEmptyString(override.explanation)) return false;
  if (isNonEmptyString(base.feedback) && !isNonEmptyString(override.feedback)) return false;
  return true;
}

export function mergeAssessmentQuestion(base, override) {
  const next = { ...base, question: override.question };
  if (base.type === "mcq" && normalizeBaseOptions(base.options).idBased) {
    const labels = normalizeOverrideOptions(override.options);
    next.options = base.options.map((o) => ({ id: String(o.id), label: labels.get(String(o.id)) }));
  }
  if (isNonEmptyString(override.explanation)) next.explanation = override.explanation;
  if (isNonEmptyString(override.feedback)) next.feedback = override.feedback;
  return next;
}

export function resolveAssessmentQuestion(base, override, preferredLang) {
  if (preferredLang === "en") return { question: base, effectiveLang: "en", isFallback: false };
  if (!override || !isCompleteAssessmentQuestion(base, override)) {
    return { question: base, effectiveLang: "en", isFallback: true };
  }
  return {
    question: mergeAssessmentQuestion(base, override),
    effectiveLang: preferredLang,
    isFallback: false,
  };
}

export function resolveMeta(baseMeta, override, preferredLang) {
  if (preferredLang === "en" || !override || !isNonEmptyString(override.title)) {
    return { meta: baseMeta, effectiveLang: "en", isFallback: preferredLang !== "en" };
  }
  return { meta: { ...baseMeta, title: override.title }, effectiveLang: preferredLang, isFallback: false };
}

/* Language-independent MCQ grading by stable option id. */
export function isMcqCorrectById(selectedOptionId, correctOptionId) {
  return (
    selectedOptionId != null &&
    correctOptionId != null &&
    String(selectedOptionId) === String(correctOptionId)
  );
}

/* Map a legacy text answer to an option id only when unambiguous. */
export function mapLegacyTextToOptionId(text, baseOptions) {
  if (typeof text !== "string") return null;
  const opts = normalizeBaseOptions(baseOptions);
  if (!opts.idBased) return null;
  const matches = [];
  for (const o of baseOptions) {
    if (String(o.label) === text) matches.push(String(o.id));
  }
  return matches.length === 1 ? matches[0] : null;
}