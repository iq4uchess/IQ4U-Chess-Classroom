import assert from "node:assert/strict";
import test from "node:test";
import {
  LANGUAGES,
  DEFAULT_LANGUAGE,
  getEnabledLanguages,
  getLanguage,
  isLanguageEnabled,
  isValidLanguage,
  getUiStrings,
  validateRegistry,
} from "../src/i18n/languages.js";

test("registry validates and defaults to English", () => {
  assert.equal(validateRegistry(), true);
  assert.equal(DEFAULT_LANGUAGE, "en");
});

test("only English and Tamil are enabled initially", () => {
  const codes = getEnabledLanguages().map((l) => l.code).sort();
  assert.deepEqual(codes, ["en", "ta"]);
});

test("language lookup + enabled checks", () => {
  assert.equal(getLanguage("ta").label, "TAM");
  assert.equal(getLanguage("zz"), null);
  assert.equal(isLanguageEnabled("en"), true);
  assert.equal(isLanguageEnabled("zz"), false);
  assert.equal(isValidLanguage("ta"), true);
  assert.equal(isValidLanguage("xx"), false);
});

test("UI strings fall back to English for missing keys", () => {
  const en = getUiStrings("en");
  const ta = getUiStrings("ta");
  assert.equal(ta.correct, "சரி");
  // every English key is present in Tamil table shape
  for (const key of Object.keys(en)) {
    assert.ok(key in ta, `missing ta key: ${key}`);
  }
  // unknown language falls back to English
  assert.equal(getUiStrings("zz").correct, en.correct);
});

test("registry descriptors carry required metadata", () => {
  for (const l of LANGUAGES) {
    assert.match(l.code, /^[a-z]{2,3}$/);
    assert.equal(typeof l.label, "string");
    assert.equal(typeof l.nativeName, "string");
    assert.equal(typeof l.enabled, "boolean");
    assert.equal(typeof l.dir, "string");
    assert.equal(typeof l.locale, "string");
  }
});