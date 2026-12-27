import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const adminWatch = readFileSync(new URL("../src/hooks/useAdminWatch.js", import.meta.url), "utf8");
const boardCard = readFileSync(new URL("../src/components/admin/BoardCard.jsx", import.meta.url), "utf8");

test("Admin keeps live student Tactics statistics and has no offline Tactics review reader", () => {
  assert.match(adminWatch, /listenAdminStudentSummary\(/, "Admin watches the live student summary, including live puzzle stats");
  assert.doesNotMatch(adminWatch, /adminWatchIndex\/tacticsReviews|listenTacticsReview|getTacticsReview/i,
    "Admin must not subscribe to or fetch offline Tactics attempt records");
  assert.doesNotMatch(boardCard, /tactics-review-card|Offline Tactics Reviews/i,
    "Admin must not render the removed offline Tactics review group");
});
