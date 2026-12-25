/**
 * Opportunity Training — topic/level configuration (Phase 1).
 *
 * Confirmed Level 1–3 canonical ordered topic lists are recorded in §6.1 of
 * `.kilo/plans/opportunity-training-plan.md` (v1.5). This module must preserve
 * those lists, v1.5 naming, and recorded definitions/priorities exactly.
 *
 * Naming (v1.5): topic label/display is `Is Our King in Check`; associated
 * opportunity/rule name is `Check Handling` (id `check-handling`). Same
 * concept — ONE topic entry, ONE scoring identity. No separate topic entries,
 * duplicate submissions, or separate scoring identities.
 *
 * Distinct concepts (separate rule IDs/validation logic, never merged/reclassified):
 * - `check-handling` — responding to a check against our own king (topic label
 *   `Is Our King in Check`).
 * - `check` — giving check to the opponent's king.
 * - `checkmate` — future, if added.
 *
 * Levels 4–20 are unconfigured placeholders. Detailed detection definitions for
 * `Capture`, `Capture and Exchange`, `Threat`, and `Check` remain unresolved and
 * must not be invented; detection logic belongs to Phase 2.
 */

export const PLAY_TRAINING_CONFIG_VERSION = 1;

export const PLAY_TRAINING_LEVEL_MIN = 1;
export const PLAY_TRAINING_LEVEL_MAX = 20;

/**
 * Confirmed Level 1–3 canonical ordered topic IDs (§6.1). Levels 4–20 are
 * intentionally unconfigured (`configured: false`, empty `topicIds`).
 */
export const PLAY_TRAINING_LEVELS = Object.freeze({
  1: Object.freeze({ configured: true, canonical: true, topicIds: Object.freeze(['material-in-danger', 'check-handling', 'capture', 'threat']) }),
  2: Object.freeze({ configured: true, canonical: true, topicIds: Object.freeze(['material-in-danger', 'check-handling', 'check', 'capture-and-exchange', 'threat']) }),
  3: Object.freeze({ configured: true, canonical: true, topicIds: Object.freeze(['material-in-danger', 'check-handling', 'check', 'capture-and-exchange', 'threat', 'development', 'pawn-spacing-advantage']) }),
  4: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  5: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  6: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  7: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  8: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  9: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  10: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  11: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  12: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  13: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  14: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  15: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  16: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  17: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  18: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  19: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
  20: Object.freeze({ configured: false, canonical: false, topicIds: Object.freeze([]) }),
});

/** Replacement metadata (guard): `Capture and Exchange` replaces `Capture` from Level 2 onward. Never show both. */
export const PLAY_TRAINING_REPLACEMENTS = Object.freeze([
  Object.freeze({ fromLevel: 2, replaces: 'capture', with: 'capture-and-exchange' }),
]);

export const PLAY_TRAINING_TOPICS = Object.freeze({
  'check-handling': Object.freeze({
    id: 'check-handling',
    label: 'Is Our King in Check', // confirmed topic label/display (every level)
    opportunityName: 'Check Handling', // associated opportunity/rule name
    ruleId: 'check-handling', // suggested internal rule ID
    scoringIdentity: 'check-handling', // one topic entry, one scoring identity
    requiredInEveryLevel: true,
    distinctFrom: Object.freeze(['check', 'checkmate']),
    submissionLimitPerPosition: null,
    instructions: Object.freeze([
      'Your king is in check. Get out of check with one legal move:',
      'Capture the checking piece.',
      'Block the check.',
      'Move your king to a safe square.',
    ]),
    // §5.3/§6.2 confirmed behavior (no invented conditions; detection logic Phase 2)
    definition: Object.freeze({
      inspectOwnKingInCheckInOriginalFen: true,
      ifInCheckIdentifyLegalResolvingMoves: true,
      onlyLegalResolvingMovesCorrect: true,
      ifNotInCheckNoApplicableOpportunity: true,
      neverMutateActualBoardDuringSearch: true,
      steps: Object.freeze([
        "Inspect whether the student's own king is currently in check in the original FEN.",
        'If the king is in check, identify the legal moves that resolve the check.',
        'Only those legal check-resolving moves qualify as correct submissions under this topic.',
        'If the king is not in check, this topic has no applicable check-handling opportunity for that position.',
        'Never mutate the actual board during Opportunity Search.',
      ]),
    }),
  }),
  capture: Object.freeze({
    id: 'capture',
    label: 'Capture',
    activeThroughLevel: 1,
    replacedBy: 'capture-and-exchange',
    submissionLimitPerPosition: null,
    instructions: Object.freeze([
      'Capture an undefended piece, or an equal or more valuable piece.',
      'Before you choose, count the attackers and defenders to see if the exchange is good.',
    ]),
    // Detailed detection definition pending — do not invent conditions (Phase 2).
    definitionStatus: 'pending',
  }),
  'capture-and-exchange': Object.freeze({
    id: 'capture-and-exchange',
    label: 'Capture and Exchange',
    activeFromLevel: 2,
    replaces: 'capture',
    submissionLimitPerPosition: null,
    instructions: Object.freeze([
      'Capture an undefended piece, or an equal or more valuable piece.',
      'Before you choose, count the attackers and defenders to see if the exchange is good.',
    ]),
    // Detailed detection definition pending — do not invent conditions (Phase 2).
    definitionStatus: 'pending',
  }),
  threat: Object.freeze({
    id: 'threat',
    label: 'Threat',
    submissionLimitPerPosition: null,
    instructions: Object.freeze([
      'Threaten an undefended piece or an equal or more valuable piece.',
      'Keep your piece safe on its new square.',
    ]),
    // Detailed detection definition pending — do not invent conditions (Phase 2).
    definitionStatus: 'pending',
  }),
  'material-in-danger': Object.freeze({
    id: 'material-in-danger',
    label: 'Is Our Material in Danger',
    opportunityName: 'Material in Danger',
    requiredInEveryLevel: true,
    submissionLimitPerPosition: null,
    instructions: Object.freeze([
      'Check the opponent\'s last move and identify what it attacks.',
      'Check every direction that protects the material: file, rank, diagonal, and knight attacks.',
      'If it is attacked, count the legal attackers and defenders and use SEE. SEE greater than 0 means the material is in danger.',
      'Also look for indirect or discovered attacks created by the opponent\'s last move.',
      'Play one legal move that saves the material and lands safely.',
    ]),
    definition: 'Detect our material that the opponent can legally win with positive SEE.',
    definitionStatus: 'confirmed',
  }),
  check: Object.freeze({
    id: 'check',
    label: 'Check',
    distinctFrom: Object.freeze(['check-handling', 'checkmate']),
    submissionLimitPerPosition: null,
    definitionNote: 'Giving check to the opponent king (distinct from Check Handling / responding to our own king in check).',
    instructions: Object.freeze([
      'Check the enemy king along an open file, rank, or diagonal. A knight can also give check.',
      'Make sure your piece is safe after giving check.',
    ]),
    // Detailed detection definition pending — do not invent conditions (Phase 2).
    definitionStatus: 'pending',
  }),
  development: Object.freeze({
    id: 'development',
    label: 'Development',
    submissionLimitPerPosition: 1, // confirmed: one move submission per position
    instructions: Object.freeze([
      'Bring a piece that has not joined the game into play. Try to move it at least three squares in one direction.',
      'If your pieces are already active, improve one by moving it to a stronger square. Move it higher up the board when that is safe.',
      'Always make sure your piece lands on a safe square.',
    ]),
    // §6.2 confirmed priority (no invented conditions; detection logic Phase 2)
    priority: Object.freeze([
      'Develop sleeping material. It must move at least 3 squares in a single direction to become active.',
      'For already developed material, choose a safe landing square that allows the piece to reach the highest rank.',
    ]),
    definitionStatus: 'confirmed-priority',
  }),
  'pawn-spacing-advantage': Object.freeze({
    id: 'pawn-spacing-advantage',
    label: 'Pawn Spacing Advantage',
    submissionLimitPerPosition: 1, // confirmed: one move submission per position
    instructions: Object.freeze([
      'Choose a pawn move that helps your pawn advance toward the last rank and promotion.',
      'Make sure the pawn lands on a safe square. Do not offer it to be captured in an exchange.',
      'Keep the pawns that protect your castled king safe. Do not move them for this opportunity.',
    ]),
    // §6.2 confirmed definition (no invented conditions; detection logic Phase 2)
    definition: 'Select a pawn move with a safe landing square that can reach the highest rank.',
    definitionStatus: 'confirmed',
  }),
});

/** Future distinct topic slot (not active in L1–3). Separate rule ID/validation from check-handling and check. */
export const PLAY_TRAINING_FUTURE_TOPICS = Object.freeze({
  checkmate: Object.freeze({
    id: 'checkmate',
    label: 'Checkmate',
    distinctFrom: Object.freeze(['check-handling', 'check']),
    definitionStatus: 'future',
  }),
});

export const PLAY_TRAINING_CONFIG = Object.freeze({
  version: PLAY_TRAINING_CONFIG_VERSION,
  levels: PLAY_TRAINING_LEVELS,
  replacements: PLAY_TRAINING_REPLACEMENTS,
  topics: PLAY_TRAINING_TOPICS,
  futureDistinctTopics: PLAY_TRAINING_FUTURE_TOPICS,
});
