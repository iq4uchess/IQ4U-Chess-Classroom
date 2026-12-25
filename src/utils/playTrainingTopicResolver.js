/**
 * Opportunity Training — cumulative level/topic resolver (Phase 1).
 *
 * Confirmed L1–L3 configs are canonical complete ordered lists (§6.1). For a
 * configured canonical level, the resolver returns that level's `topicIds` in
 * exact order, then applies idempotent replacement/dedup guards that MUST NOT
 * produce duplicates and MUST NOT reorder the canonical list.
 *
 * Levels 4–20 are unconfigured until supplied; resolver reports unconfigured
 * state rather than inventing topic lists.
 */

import {
  PLAY_TRAINING_LEVEL_MAX,
  PLAY_TRAINING_LEVEL_MIN,
  PLAY_TRAINING_LEVELS,
  PLAY_TRAINING_REPLACEMENTS,
  PLAY_TRAINING_TOPICS,
} from '../config/playTrainingTopics.js';

/**
 * Apply replacement/dedup guards idempotently without reordering.
 * - Removes `replaces` only when `with` is present at/after the active fromLevel context.
 * - Ensures each topic ID appears at most once (keeps first occurrence).
 * - Never changes relative order of retained items.
 */
export function applyTopicGuards(topicIds, { level } = {}) {
  const source = Array.isArray(topicIds) ? topicIds.filter((id) => typeof id === 'string' && id) : [];
  const activeReplacements = PLAY_TRAINING_REPLACEMENTS.filter((r) => Number(level) >= Number(r.fromLevel));
  let out = source.slice();

  for (const rep of activeReplacements) {
    if (out.includes(rep.with)) {
      out = out.filter((id) => id !== rep.replaces);
    }
  }

  const seen = new Set();
  const deduped = [];
  for (const id of out) {
    if (seen.has(id)) continue;
    seen.add(id);
    deduped.push(id);
  }
  return deduped;
}

export function resolveTrainingLevel(level) {
  const n = Number(level);
  if (!Number.isInteger(n) || n < PLAY_TRAINING_LEVEL_MIN || n > PLAY_TRAINING_LEVEL_MAX) {
    return {
      ok: false,
      level: n,
      configured: false,
      canonical: false,
      topicIds: [],
      topics: [],
      error: `invalid-level:${String(level)}`,
    };
  }

  const def = PLAY_TRAINING_LEVELS[n];
  if (!def) {
    return { ok: false, level: n, configured: false, canonical: false, topicIds: [], topics: [], error: `missing-level:${n}` };
  }

  const guardedTopicIds = def.configured ? applyTopicGuards(def.topicIds, { level: n }) : [];
  const topics = guardedTopicIds.map((id) => PLAY_TRAINING_TOPICS[id]).filter(Boolean);

  return {
    ok: !!def.configured,
    level: n,
    configured: !!def.configured,
    canonical: !!def.canonical,
    topicIds: guardedTopicIds,
    topics,
    error: def.configured ? null : `unconfigured-level:${n}`,
  };
}

export function getTopicById(topicId) {
  return PLAY_TRAINING_TOPICS[topicId] || null;
}

export function isLevelConfigured(level) {
  const n = Number(level);
  return !!PLAY_TRAINING_LEVELS[n]?.configured;
}
