import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveTeachingPage,
  resolveAssessmentQuestion,
  resolveMeta,
  isMcqCorrectById,
  mapLegacyTextToOptionId,
  normalizeBaseOptions,
  isCompleteTeachingPage,
  isCompleteAssessmentQuestion,
} from "../src/i18n/resolver.js";
import { validateBaseLesson, validateTranslation } from "../src/i18n/validation.js";
import { parseTranslationPath } from "../src/i18n/translationLoader.js";

const baseLesson = {
  meta: { id: "lesson-53", title: "King Left in the Centre" },
  teaching: [
    { id: 1, title: "Intro", content: "Hello world" },
    {
      id: 2,
      title: "Table page",
      content: "See [[TABLE_0]] end",
      tables: [{ headers: ["A", "B"], rows: [["1", "2"]] }],
    },
    {
      id: 3,
      title: "MCQ page",
      content: "Pick one",
      teachingQuestion: {
        type: "mcq",
        question: "Which?",
        options: [
          { id: "a", label: "A opt" },
          { id: "b", label: "B opt" },
        ],
        correctOptionId: "b",
      },
    },
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "What?",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      correctOptionId: "b",
    },
  ],
};

test("english preferred returns base unchanged", () => {
  const r = resolveTeachingPage(baseLesson.teaching[0], { title: "X", content: "Y" }, "en");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, false);
  assert.equal(r.page, baseLesson.teaching[0]);
});

test("complete Tamil page resolves to Tamil", () => {
  const ov = { title: "அறிமுகம்", content: "வணக்கம்" };
  const r = resolveTeachingPage(baseLesson.teaching[0], ov, "ta");
  assert.equal(r.effectiveLang, "ta");
  assert.equal(r.isFallback, false);
  assert.equal(r.page.title, "அறிமுகம்");
  // base not mutated
  assert.equal(baseLesson.teaching[0].title, "Intro");
});

test("incomplete Tamil page falls back to English (whole unit)", () => {
  const r = resolveTeachingPage(baseLesson.teaching[0], { title: "அறிமுகம்" }, "ta");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, true);
  assert.equal(r.page, baseLesson.teaching[0]);
});

test("missing override falls back to English", () => {
  const r = resolveTeachingPage(baseLesson.teaching[0], null, "ta");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, true);
});

test("table page requires full table translation", () => {
  const good = {
    title: "T",
    content: "See [[TABLE_0]] end",
    tables: [{ headers: ["அ", "ஆ"], rows: [["1", "2"]] }],
  };
  assert.equal(resolveTeachingPage(baseLesson.teaching[1], good, "ta").effectiveLang, "ta");
  const badHeaders = { ...good, tables: [{ headers: ["அ"], rows: [["1", "2"]] }] };
  assert.equal(resolveTeachingPage(baseLesson.teaching[1], badHeaders, "ta").effectiveLang, "en");
  const badToken = { ...good, content: "no token here" };
  assert.equal(resolveTeachingPage(baseLesson.teaching[1], badToken, "ta").effectiveLang, "en");
});

test("MCQ page requires all option labels", () => {
  const good = {
    title: "T",
    content: "Pick",
    teachingQuestion: { question: "எது?", options: { a: "அ", b: "ஆ" } },
  };
  assert.equal(resolveTeachingPage(baseLesson.teaching[2], good, "ta").effectiveLang, "ta");
  const incomplete = {
    title: "T",
    content: "Pick",
    teachingQuestion: { question: "எது?", options: { a: "அ" } },
  };
  assert.equal(resolveTeachingPage(baseLesson.teaching[2], incomplete, "ta").effectiveLang, "en");
});

test("legacy string-option MCQ is not translatable", () => {
  const legacy = {
    id: 9,
    title: "Legacy",
    content: "q",
    teachingQuestion: { type: "mcq", question: "Q", options: ["x", "y"], correctAnswer: "x" },
  };
  const ov = {
    title: "T",
    content: "T",
    teachingQuestion: { question: "T", options: { 0: "T", 1: "T" } },
  };
  assert.equal(isCompleteTeachingPage(legacy, ov), false);
  assert.equal(resolveTeachingPage(legacy, ov, "ta").effectiveLang, "en");
});

test("assessment question id-based complete/incomplete", () => {
  const good = { question: "என்ன?", options: { a: "A", b: "B" } };
  assert.equal(resolveAssessmentQuestion(baseLesson.assessment[0], good, "ta").effectiveLang, "ta");
  const bad = { question: "என்ன?", options: { a: "A" } };
  const r = resolveAssessmentQuestion(baseLesson.assessment[0], bad, "ta");
  assert.equal(r.effectiveLang, "en");
  assert.equal(r.isFallback, true);
  assert.equal(isCompleteAssessmentQuestion(baseLesson.assessment[0], bad), false);
});

test("id-based grading is language independent", () => {
  assert.equal(isMcqCorrectById("b", "b"), true);
  assert.equal(isMcqCorrectById("a", "b"), false);
  assert.equal(isMcqCorrectById(null, "b"), false);
});

test("legacy text → id mapping is unambiguous only", () => {
  const opts = [
    { id: "a", label: "Apple" },
    { id: "b", label: "Banana" },
  ];
  assert.equal(mapLegacyTextToOptionId("Banana", opts), "b");
  assert.equal(mapLegacyTextToOptionId("Cherry", opts), null);
  const dup = [
    { id: "a", label: "Same" },
    { id: "b", label: "Same" },
  ];
  assert.equal(mapLegacyTextToOptionId("Same", dup), null);
});

test("normalizeBaseOptions detects id-based vs legacy", () => {
  assert.equal(normalizeBaseOptions([{ id: "a", label: "A" }]).idBased, true);
  assert.equal(normalizeBaseOptions(["A", "B"]).idBased, false);
});

test("resolveMeta falls back when title missing", () => {
  assert.equal(resolveMeta(baseLesson.meta, null, "ta").effectiveLang, "en");
  assert.equal(resolveMeta(baseLesson.meta, { title: "T" }, "ta").meta.title, "T");
});

test("validateBaseLesson passes on id-based base", () => {
  const { errors } = validateBaseLesson(baseLesson);
  assert.deepEqual(errors, []);
});

test("validateTranslation reports structural + coverage", () => {
  const override = {
    teaching: {
      1: { title: "T", content: "T" },
      99: { title: "X", content: "Y" }, // unknown page
    },
    assessment: {
      q1: { question: "Q", options: { a: "A" } }, // missing b
    },
  };
  const { structural, coverage } = validateTranslation(baseLesson, override);
  assert.ok(structural.some((e) => e.includes("unknown page id 99")));
  assert.ok(structural.some((e) => e.includes("missing option label b")));
  assert.ok(coverage.some((c) => c.includes("teaching page 2")));
  assert.ok(coverage.some((c) => c.includes("teaching page 3")));
});

test("parseTranslationPath extracts lesson + lang", () => {
  assert.deepEqual(parseTranslationPath("../lessons/translations/lesson-53.ta.js"), {
    lessonId: "lesson-53",
    lang: "ta",
  });
  assert.equal(parseTranslationPath("../lessons/translations/lesson-53.xx.js"), null);
  assert.equal(parseTranslationPath("../lessons/translations/random.js"), null);
});