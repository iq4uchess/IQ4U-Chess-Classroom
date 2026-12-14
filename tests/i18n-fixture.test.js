import assert from "node:assert/strict";
import test from "node:test";
import fixture from "./fixtures/lesson-53.ta.js";
import { resolveTeachingPage, resolveAssessmentQuestion } from "../src/i18n/resolver.js";
import { validateTranslation } from "../src/i18n/validation.js";

const base = {
  meta: { id: "lesson-53", title: "King Left in the Centre" },
  teaching: [
    { id: 1, title: "Introduction", content: "Today we learn." },
    { id: 2, title: "Importance of Castling", content: "Castle early." },
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "What does a king left in the centre mean?",
      options: [
        { id: "a", label: "The king has captured a pawn." },
        { id: "b", label: "The player has not castled in time." },
        { id: "c", label: "The king has already castled." },
        { id: "d", label: "The king is attacking the centre." },
      ],
      correctOptionId: "b",
    },
    {
      id: "q2",
      type: "mcq",
      question: "Two purposes of castling?",
      options: [
        { id: "a", label: "King safety and rook development." },
        { id: "b", label: "Queen development." },
      ],
      correctOptionId: "a",
    },
  ],
};

test("fixture: page 1 resolves to Tamil", () => {
  const r = resolveTeachingPage(base.teaching[0], fixture.teaching[1], "ta");
  assert.equal(r.effectiveLang, "ta");
  assert.equal(r.page.title, "அறிமுகம்");
});

test("fixture: page 2 (omitted) falls back to English", () => {
  const r = resolveTeachingPage(base.teaching[1], fixture.teaching[2], "ta");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, true);
  assert.equal(r.page, base.teaching[1]);
});

test("fixture: q1 resolves to Tamil with stable ids", () => {
  const r = resolveAssessmentQuestion(base.assessment[0], fixture.assessment.q1, "ta");
  assert.equal(r.effectiveLang, "ta");
  assert.equal(r.question.correctOptionId, "b");
  assert.equal(r.question.options[1].id, "b");
});

test("fixture: q2 (omitted) falls back to English", () => {
  const r = resolveAssessmentQuestion(base.assessment[1], fixture.assessment.q2, "ta");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, true);
});

test("fixture: validator reports coverage gaps, no structural errors", () => {
  const { structural, coverage } = validateTranslation(base, fixture);
  assert.deepEqual(structural, []);
  assert.ok(coverage.some((c) => c.includes("teaching page 2")));
  assert.ok(coverage.some((c) => c.includes("assessment q2")));
});