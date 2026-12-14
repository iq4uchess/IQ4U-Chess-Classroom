Module: Lessons
Document: Multilingual
Version: 1.0
Last Updated: 2026-12-03
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, ../../AI/AI-RULES.md, ../../README.md
Owner: Docs System

# Multilingual Lesson System

The Classroom lesson renderer (`src/pages/classroom.jsx`) supports multiple languages
for **lesson content only** — both Teaching and Assessment Sessions. English (`en`) is the
default and mandatory fallback; Tamil (`ta`) is the first additional language. The renderer
is local-only (no Firebase room sync), so each user's language preference is independent and
purely device-local.

**Scope:** language switching affects only user-supplied lesson content (lesson title, teaching
page titles/content/tables, teaching questions, assessment questions/options, and user-supplied
explanations). All shared Classroom UI stays in English regardless of the selected language:
navigation panel, Previous/Next/Go/Submit/Skip/Language buttons, Teaching/Assessment labels,
page/question counters, Correct/Incorrect feedback, score/result labels, system instructions,
confirmation dialogs, and error/status messages.

## Architecture (where things live)

| Concern | File |
|---|---|
| Language registry + shared UI strings | `src/i18n/languages.js` |
| UID-scoped preference provider | `src/i18n/LanguageProvider.jsx` |
| Pure resolver (allowlist merge + whole-unit fallback) | `src/i18n/resolver.js` |
| Lazy translation discovery + cache | `src/i18n/translationLoader.js` |
| Stale-response-safe loader hook | `src/i18n/useTranslation.js` |
| Language button + dropdown | `src/i18n/LanguageControl.jsx` |
| Pure validators | `src/i18n/validation.js` |
| Dev validation script | `scripts/check-translations.mjs` |
| Translation modules | `src/lessons/translations/lesson-<id>.<code>.js` |

The provider wraps **only** the Classroom route (`src/App.jsx`), so unrelated pages
(Dashboard/Play/Admin) never re-render on a language change.

## Language registry

`LANGUAGES` in `src/i18n/languages.js` is the single source of truth. Each descriptor has
`code`, `label`, `nativeName`, `enabled`, `isDefault`, `dir`, `locale`. `validateRegistry()`
runs at import and throws on duplicate codes, invalid identifiers, a missing/disabled default,
or conflicting defaults. The dropdown is generated from `getEnabledLanguages()`.

`UI_STRINGS` is retained for registry/seeding completeness, but the renderer always uses the
English table (`getUiStrings("en")`) so shared UI never changes language.

## Preference

Stored in `localStorage` under `iq4u_lesson_language_v1_${uid}` (anonymous users use
`..._anon`). Invalid/disabled/absent values fall back to `en`. The provider re-reads on
account switch and only writes on an explicit selection, so auth-loading states cannot
overwrite another user's preference. No Firebase reads/writes/listeners are added.

## Preferred vs Effective language

- **Preferred** — the user's selected language (persisted).
- **Effective** — the language actually shown for the current page/question.

If the preferred language has no **complete** translation for the current unit, the whole
unit renders in English and the Language button shows an `EN fallback` badge. The preferred
language is never overwritten; a later unit with a complete translation shows it again.

## Translation modules

File name: `src/lessons/translations/lesson-<id>.<code>.js` (e.g. `lesson-53.ta.js`).
Discovered lazily via `import.meta.glob("../lessons/translations/*.js")` — the language code
is parsed from the filename and validated against the registry (no hardcoded codes). Modules
live in a subfolder with non-`lessonN_` names, so the manifest generator
(`scripts/generate-lesson-manifest.mjs`) never treats them as lessons.

A module contains **text only** and is keyed by canonical ids:

```js
export default {
  meta: { title: "…" },
  teaching: {
    1: { title: "…", content: "…", tables: [{ headers: ["…"], rows: [["…"]] }],
         teachingQuestion: { question: "…", options: { a: "…", b: "…" } } },
  },
  assessment: {
    q1: { question: "…", options: { a: "…", b: "…", c: "…", d: "…" }, explanation: "…" },
  },
};
```

### Translatable fields (allowlist)

- `meta.title`
- teaching page: `title`, `content`, `tables[].headers`, `tables[].rows[][]`,
  `teachingQuestion.question`, `teachingQuestion.options` (labels by option id)
- assessment question: `question`, `options` (labels by option id), `explanation`, `feedback`

**Never** translated (always taken from the canonical English base): `id`, `type`, `fen`,
`pgn`, `moves`, `shapes`, `correctOptionId`, `correctAnswer`, `correctSquares`,
`correctMoves`, `passcode`, `order`, `level`, table structure and `[[TABLE_n]]` tokens.
The resolver never mutates the base lesson and rejects forbidden override fields.

## Stable option IDs (language-independent grading)

Multilingual MCQs (Teaching **and** Assessment) use stable option ids:

```js
{ id: "q1", type: "mcq", question: "…",
  options: [ { id: "a", label: "…" }, { id: "b", label: "…" } ],
  correctOptionId: "b" }
```

Grading compares the selected **option id** to `correctOptionId` — never translated text.
Legacy English-only MCQs (string `options` + `correctAnswer`) still work via the text-compare
path. A legacy MCQ must be migrated to id-based options before it can be translated.

## sessionStorage compatibility

Assessment answers persist as `{ schemaVersion: 2, status, assessmentIndex, assessmentAnswers }`
where each id-based answer keeps a **dual representation**: `optionId` (stable id, used for
grading) and `answer` (canonical English label, for rollback compatibility). On load,
`normalizeAssessmentAnswers` maps a legacy text answer to an option id only when the mapping
is unambiguous; ambiguous/unknown values are preserved without fabricating correctness.
Teaching `teachingMcqAnswer` is likewise mapped text→id on restore. Normalization is
deterministic and idempotent; a migration failure is never treated as a new wrong answer.

## English fallback & completeness

Fallback is **whole-unit** (never field-by-field). A page/question is shown in the preferred
language only if every required translatable field present in the base is translated
(title/content, all referenced tables with matching dimensions, all MCQ option labels, etc.).
Missing/empty/whitespace/invalid/partial → complete English unit. Chess notation, FEN, PGN,
coordinates and ids remaining in English are not treated as missing translations.

## Validation

`node scripts/check-translations.mjs [--base <file> | --all]` reports:

- **Structural errors** (exit non-zero): unknown page/question ids, duplicate/invalid option
  ids, invalid `correctOptionId`, forbidden field overrides, table/token mismatch, incomplete
  present units, legacy MCQ in a translated unit.
- **Coverage warnings** (non-fatal): untranslated optional pages/questions (English fallback).

Pure validators live in `src/i18n/validation.js` and are unit-tested.

## How to add a language

1. Append a descriptor to `LANGUAGES` and add `UI_STRINGS[code]` (same keys as `en`).
2. Add `src/lessons/translations/lesson-<id>.<code>.js` modules with translated text.
3. Run `node scripts/check-translations.mjs --all` and `npm run build`.

No renderer, loader, dropdown, or assessment-engine change is required.

## How to add translations to a lesson

- **Teaching**: add entries under `teaching[pageId]` with the allowed text fields.
- **Assessment**: add entries under `assessment[questionId]`; MCQs must already be id-based.
- Keep option ids and `correctOptionId` identical to the base; translate labels only.

## Translation discovery troubleshooting (Vite cache)

When a new translation module is created, `import.meta.glob` in `translationLoader.js` must
discover it. If the module exists but the loader returns `status: "unavailable"`:

1. **Verify the filename** matches `lesson-<id>.<code>.js` and the language code is in
   `LANGUAGES` with `enabled: true`.
2. **Clear the Vite dev cache**: `Remove-Item -Recurse -Force node_modules/.vite`
3. **Restart the dev server** (`npm run dev`) so `import.meta.glob` re-scans the
   `translations/` directory.
4. **Confirm** by checking the built `classroom` chunk for the glob key
   `/src/lessons/translations/lesson-<id>.<code>.js` and a separate lazy chunk
   `lesson-<id>.<code>-*.js`.

Do **not** modify valid translation content, disable fallback, or change the multilingual
architecture to resolve a caching issue. This procedure applies to all future translation
modules.

## Performance

English users download no translation modules. A non-English user loads only the current
lesson's translation chunk (lazy `import.meta.glob`), cached in-memory and de-duplicated for
concurrent requests. Language switching does not re-initialize Chessground or the chess
engine (board effect dependencies are unchanged; no language-dependent React keys).

## Rollback

The feature is additive (`src/i18n/*`, small edits in `App.jsx`/`classroom.jsx`/`index.css`,
one lesson, one script, this doc). Reverting restores English-only behaviour. Persisted
answers keep the canonical English `answer`, so the previous text-compare code can still read
them; completed answers keep `isCorrect`. The `iq4u_lesson_language_v1_*` key is inert if
unused. No Firebase/schema rollback is required.

## Validation status (verified)

- **Unit tests** (`node --test tests/i18n-*.test.js`): 25/25 pass — registry, resolver,
  whole-unit fallback, tables, legacy text→id mapping, validators, fixture.
- **Translation validator** (`node scripts/check-translations.mjs`): `lesson-53.ta`
  structural OK, full coverage of all 18 teaching pages and 38 assessment questions.
- **Production build** (`vite build`): success; `classroom` chunk ~25 kB and a separate
  lazy `lesson-53.ta` chunk (~67 kB) that English users do not download.
- **Browser (Playwright) runtime tests: NOT EXECUTED / BLOCKED.** The approved offline
  profile (`VITE_ADMIN_OFFLINE_PROFILING=1`) does not establish an authenticated session
  (synthetic auth sets `isAnonymous:false`, so `subscribeToAuth` never fires and the app
  shows "Please login to continue."). The standard Playwright `auth.setup.js` requires live
  Firebase credentials, which are out of scope. No production code was changed to work
  around this environment limitation.

## Known limitations

- Account-level cross-device language sync is out of scope (device-local only).
- No runtime/auto translation; content is supplied manually.
- `dir: rtl` is not implemented; only `ltr` languages are enabled.

## Root-cause note: "TAM falls back to English" (resolved)

Symptom: selecting TAM on lesson-53 appeared to fall back to English even though
`src/lessons/translations/lesson-53.ta.js` exists.

Investigation findings (no data defect found):

- **Discovery/loading** — `translationLoader.js` globs `/src/lessons/translations/*.js`
  and keys modules as `lesson-<id>.<code>.js`. The built `classroom` chunk contains the
  matching key `"/src/lessons/translations/lesson-53.ta.js"` and Vite emits a separate
  lazy `lesson-53.ta-*.js` chunk. Discovery is correct.
- **Id mappings** — base `meta.id` is `lesson-53`; teaching page ids `1..18`; assessment
  ids `q1..q38`; MCQ options are id-based (`a/b/c/d`) with `correctOptionId`. The Tamil
  module uses the identical ids. No mismatch.
- **Schema/completeness** — `validateTranslation` reports `structural: OK` and full
  coverage; `resolveTeachingPage`/`resolveAssessmentQuestion` resolve page 1 and q1 to
  `effectiveLang: "ta"`, `isFallback: false` in a Node repro against the real files.
- **Preferred/effective state** — `LanguageProvider` persists `ta` under the UID-scoped
  key; `useTranslation` is stale-safe. No state defect.
- **Stale cache** — a stale Vite `node_modules/.vite` cache was the most likely runtime
  cause; clearing it (`Remove-Item -Recurse -Force node_modules/.vite`) plus a clean
  `vite build` produces the correct Tamil chunk and loader key.

Resolution: no production code change was required for the Tamil data path; the fix is
clearing the stale Vite cache and rebuilding. The Tamil module is correctly structured and
complete and must not be recreated. Browser runtime verification remains BLOCKED by the
offline-auth environment limitation above (unrelated to Tamil).