/* Pure translation validators (no React / browser APIs).
 * Categories:
 *  - structural: developer errors that must be fixed (unknown ids, duplicate/invalid
 *    option ids, bad correct-answer refs, forbidden overrides, table/token mismatch,
 *    incomplete present units, legacy MCQ in a translated unit).
 *  - coverage: untranslated optional units (handled by English fallback at runtime).
 */
import { normalizeBaseOptions } from "./resolver.js";

const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;

const PAGE_ALLOWED = new Set(["title", "content", "tables", "teachingQuestion"]);
const TQ_ALLOWED = new Set(["question", "options"]);
const ASSESS_ALLOWED = new Set(["question", "options", "explanation", "feedback"]);
const META_ALLOWED = new Set(["title"]);

function tableTokens(content) {
  const s = new Set();
  if (typeof content !== "string") return s;
  const re = /\[\[TABLE_(\d+)\]\]/g;
  let m;
  while ((m = re.exec(content))) s.add(Number(m[1]));
  return s;
}

function checkForbidden(obj, allowed, path, errors) {
  if (!obj || typeof obj !== "object") return;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`${path}: forbidden/non-translatable field "${key}"`);
    }
  }
}

/* Validate the canonical (English) base lesson. */
export function validateBaseLesson(lesson) {
  const errors = [];
  const legacyMcq = [];
  if (!lesson || typeof lesson !== "object") {
    return { errors: ["lesson is not an object"], legacyMcq };
  }
  if (!isNonEmptyString(lesson.meta?.id)) errors.push("meta.id missing");

  const pageIds = new Set();
  for (const page of lesson.teaching || []) {
    if (!page.id) errors.push(`teaching page missing id`);
    if (pageIds.has(page.id)) errors.push(`duplicate teaching page id: ${page.id}`);
    pageIds.add(page.id);
    const tokens = tableTokens(page.content);
    const tables = Array.isArray(page.tables) ? page.tables : [];
    for (const t of tokens) {
      if (!tables[t]) errors.push(`page ${page.id}: content references missing table [[TABLE_${t}]]`);
    }
    const tq = page.teachingQuestion;
    if (tq && tq.type === "mcq") {
      const opts = normalizeBaseOptions(tq.options);
      if (!opts.idBased) {
        legacyMcq.push(`teaching page ${page.id}`);
      } else {
        const seen = new Set();
        for (const id of opts.order) {
          if (seen.has(id)) errors.push(`page ${page.id}: duplicate option id ${id}`);
          seen.add(id);
        }
        if (tq.correctOptionId != null && !seen.has(String(tq.correctOptionId))) {
          errors.push(`page ${page.id}: correctOptionId not in options`);
        }
      }
    }
  }

  const qIds = new Set();
  for (const q of lesson.assessment || []) {
    if (!q.id) errors.push(`assessment question missing id`);
    if (qIds.has(q.id)) errors.push(`duplicate assessment question id: ${q.id}`);
    qIds.add(q.id);
    if (q.type === "mcq") {
      const opts = normalizeBaseOptions(q.options);
      if (!opts.idBased) {
        legacyMcq.push(`assessment ${q.id}`);
      } else {
        const seen = new Set();
        for (const id of opts.order) {
          if (seen.has(id)) errors.push(`assessment ${q.id}: duplicate option id ${id}`);
          seen.add(id);
        }
        if (q.correctOptionId != null && !seen.has(String(q.correctOptionId))) {
          errors.push(`assessment ${q.id}: correctOptionId not in options`);
        }
      }
    }
  }
  return { errors, legacyMcq };
}

/* Validate a translation override against the base. */
export function validateTranslation(base, override) {
  const structural = [];
  const coverage = [];
  if (!override || typeof override !== "object") {
    return { structural: ["override is not an object"], coverage };
  }
  checkForbidden(override, new Set(["meta", "teaching", "assessment"]), "override", structural);
  if (override.meta) checkForbidden(override.meta, META_ALLOWED, "meta", structural);

  const basePages = new Map((base.teaching || []).map((p) => [String(p.id), p]));
  const overridePages = override.teaching || {};
  for (const [pid, ov] of Object.entries(overridePages)) {
    const page = basePages.get(String(pid));
    if (!page) {
      structural.push(`teaching: unknown page id ${pid}`);
      continue;
    }
    checkForbidden(ov, PAGE_ALLOWED, `teaching.${pid}`, structural);
    if (ov.teachingQuestion) {
      checkForbidden(ov.teachingQuestion, TQ_ALLOWED, `teaching.${pid}.teachingQuestion`, structural);
      const tq = page.teachingQuestion;
      if (tq && tq.type === "mcq" && !normalizeBaseOptions(tq.options).idBased) {
        structural.push(`teaching.${pid}: legacy MCQ must be migrated to option ids before translation`);
      }
      if (tq && tq.type === "mcq" && isNonEmptyString(ov.teachingQuestion.question)) {
        const baseOpts = normalizeBaseOptions(tq.options);
        const labels = Array.isArray(ov.teachingQuestion.options)
          ? new Map(ov.teachingQuestion.options.map((o) => [String(o.id), o.label]))
          : new Map(Object.entries(ov.teachingQuestion.options || {}));
        for (const id of baseOpts.order) {
          if (!isNonEmptyString(labels.get(id))) {
            structural.push(`teaching.${pid}: missing option label ${id}`);
          }
        }
      }
    }
    if (isNonEmptyString(page.content)) {
      if (!isNonEmptyString(ov.content)) {
        structural.push(`teaching.${pid}: missing content translation`);
      } else {
        const bt = tableTokens(page.content);
        const ot = tableTokens(ov.content);
        if (bt.size !== ot.size) structural.push(`teaching.${pid}: table token count mismatch`);
        for (const t of bt) if (!ot.has(t)) structural.push(`teaching.${pid}: missing token [[TABLE_${t}]]`);
      }
    }
    if (Array.isArray(page.tables) && page.tables.length) {
      if (!Array.isArray(ov.tables)) {
        structural.push(`teaching.${pid}: missing tables translation`);
      } else {
        for (let i = 0; i < page.tables.length; i += 1) {
          const bt = page.tables[i];
          const ot = ov.tables[i];
          if (!ot || !Array.isArray(ot.headers) || !Array.isArray(ot.rows)) {
            structural.push(`teaching.${pid}: table ${i} malformed`);
            continue;
          }
          if (ot.headers.length !== bt.headers.length) {
            structural.push(`teaching.${pid}: table ${i} header length mismatch`);
          }
          if (ot.rows.length !== bt.rows.length) {
            structural.push(`teaching.${pid}: table ${i} row count mismatch`);
          }
        }
      }
    }
    if (isNonEmptyString(page.title) && !isNonEmptyString(ov.title)) {
      structural.push(`teaching.${pid}: missing title translation`);
    }
  }

  const baseQ = new Map((base.assessment || []).map((q) => [String(q.id), q]));
  const overrideQ = override.assessment || {};
  for (const [qid, ov] of Object.entries(overrideQ)) {
    const q = baseQ.get(String(qid));
    if (!q) {
      structural.push(`assessment: unknown question id ${qid}`);
      continue;
    }
    checkForbidden(ov, ASSESS_ALLOWED, `assessment.${qid}`, structural);
    if (!isNonEmptyString(ov.question)) {
      structural.push(`assessment.${qid}: missing question translation`);
    }
    if (q.type === "mcq") {
      const opts = normalizeBaseOptions(q.options);
      if (!opts.idBased) {
        structural.push(`assessment.${qid}: legacy MCQ must be migrated to option ids before translation`);
      } else {
        const labels = Array.isArray(ov.options)
          ? new Map(ov.options.map((o) => [String(o.id), o.label]))
          : new Map(Object.entries(ov.options || {}));
        for (const id of opts.order) {
          if (!isNonEmptyString(labels.get(id))) {
            structural.push(`assessment.${qid}: missing option label ${id}`);
          }
        }
        for (const id of labels.keys()) {
          if (!opts.order.includes(id)) structural.push(`assessment.${qid}: unknown option id ${id}`);
        }
      }
    }
  }

  /* coverage: base units with no override entry */
  for (const [pid] of basePages) {
    if (!(pid in overridePages)) coverage.push(`teaching page ${pid} untranslated`);
  }
  for (const [qid] of baseQ) {
    if (!(qid in overrideQ)) coverage.push(`assessment ${qid} untranslated`);
  }
  return { structural, coverage };
}