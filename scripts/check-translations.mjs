/* Multilingual translation validator (development / CI, read-only).
 *
 * Usage:
 *   node scripts/check-translations.mjs                 # validate all translation modules
 *   node scripts/check-translations.mjs --base <file>   # validate one canonical lesson
 *   node scripts/check-translations.mjs --all           # validate every lesson + translations
 *
 * Structural errors cause a non-zero exit code. Coverage gaps are warnings
 * (handled by English fallback at runtime).
 */
import { readdir, readFile, copyFile, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateBaseLesson, validateTranslation } from "../src/i18n/validation.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lessonsDir = path.join(root, "src", "lessons");
const translationsDir = path.join(lessonsDir, "translations");

async function importLesson(file) {
  const tmp = path.join(lessonsDir, `__check_${Date.now()}_${Math.random().toString(36).slice(2)}.mjs`);
  await copyFile(file, tmp);
  try {
    const mod = await import(pathToFileURL(tmp).href);
    return mod.default;
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

function report(label, structural, coverage) {
  console.log(`\n=== ${label} ===`);
  if (structural.length) {
    console.log(`  STRUCTURAL ERRORS (${structural.length}):`);
    for (const e of structural) console.log(`    ✗ ${e}`);
  } else {
    console.log("  structural: OK");
  }
  if (coverage.length) {
    console.log(`  coverage warnings (${coverage.length}):`);
    for (const c of coverage) console.log(`    • ${c}`);
  }
  return structural.length;
}

async function main() {
  const args = process.argv.slice(2);
  let totalErrors = 0;

  if (args[0] === "--base") {
    const files = args.slice(1);
    if (!files.length) {
      console.error("No base lesson files provided");
      process.exit(2);
    }
    for (const f of files) {
      const lesson = await importLesson(path.resolve(f));
      const { errors, legacyMcq } = await validateBaseLesson(lesson);
      totalErrors += report(f, errors, legacyMcq.map((m) => `legacy MCQ (English-only): ${m}`));
    }
    process.exit(totalErrors ? 1 : 0);
  }

  const allLessons = args.includes("--all");
  const baseCache = new Map();

  if (allLessons) {
    const files = (await readdir(lessonsDir)).filter((n) => /^lesson\d+_.*\.jsx$/.test(n));
    for (const file of files) {
      const lesson = await importLesson(path.join(lessonsDir, file));
      const id = lesson?.meta?.id;
      if (id) baseCache.set(id, lesson);
      const { errors, legacyMcq } = await validateBaseLesson(lesson);
      totalErrors += report(`base ${id || file}`, errors, legacyMcq.map((m) => `legacy MCQ: ${m}`));
    }
  }

  let translationFiles = [];
  try {
    translationFiles = (await readdir(translationsDir)).filter((n) => /^lesson-.+\.[a-z]{2,3}\.js$/.test(n));
  } catch {
    console.log("\n(no translations directory yet)");
  }

  for (const file of translationFiles) {
    const m = file.match(/^lesson-(.+)\.([a-z]{2,3})\.js$/);
    const id = `lesson-${m[1]}`;
    const lang = m[2];
    let base = baseCache.get(id);
    if (!base) {
      const prefix = id.replace(/-/g, "");
      const baseFile = (await readdir(lessonsDir)).find(
        (n) => (n.startsWith(`${id}_`) || n.startsWith(`${prefix}_`)) && n.endsWith(".jsx"),
      );
      if (baseFile) {
        base = await importLesson(path.join(lessonsDir, baseFile));
        baseCache.set(id, base);
      }
    }
    if (!base) {
      totalErrors += report(`${file}`, [`unknown lesson id ${id} (no base lesson)`], []);
      continue;
    }
    const override = (await import(pathToFileURL(path.join(translationsDir, file)).href)).default;
    const { structural, coverage } = validateTranslation(base, override);
    totalErrors += report(`${id}.${lang}`, structural, coverage);
  }

  console.log(`\n${totalErrors ? "FAILED" : "PASSED"} with ${totalErrors} structural error(s)`);
  process.exit(totalErrors ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});