import { readFile } from "node:fs/promises";
import { planGameplayBackfillPage } from "../src/gameplayBackfill.js";

function argument(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] || null;
}

const inputPath = process.argv[2];
const migrationAt = Number(argument("--migration-at"));
const now = Number(argument("--now", Date.now()));
const maxRecords = Number(argument("--max-records", 250));
if (!inputPath || !Number.isSafeInteger(migrationAt) || !Number.isSafeInteger(now)
  || !Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 1000) {
  throw new Error("Usage: node scripts/plan-gameplay-backfill.mjs <page.json> --migration-at <epoch-ms> [--now <epoch-ms>] [--max-records 1..1000]");
}

const inputText = await readFile(inputPath, "utf8");
if (Buffer.byteLength(inputText, "utf8") > 10 * 1024 * 1024) {
  throw new RangeError("Backfill input page exceeds 10 MiB");
}
const input = JSON.parse(inputText.replace(/^\uFEFF/, ""));
const plan = planGameplayBackfillPage({ ...input, migrationAt, now, maxRecords });
process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
