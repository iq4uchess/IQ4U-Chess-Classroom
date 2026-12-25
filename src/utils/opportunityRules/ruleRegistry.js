import { checkHandlingRule } from './checkHandlingRule.js';
import { checkRule } from './checkRule.js';
import { captureAndExchangeRule, captureRule } from './captureRule.js';
import { threatRule } from './threatRule.js';
import { developmentRule } from './developmentRule.js';
import { pawnSpacingAdvantageRule } from './pawnSpacingAdvantageRule.js';
import { materialInDangerRule } from './materialInDangerRule.js';
import { makePendingDefinitionRule } from './pendingDefinitionRule.js';

/**
 * Rule registry keyed by topic ID (Phase 2). Unknown IDs fail safely via engine.
 * Check-related concepts are distinct: check-handling, check, (future) checkmate.
 */
export const OPPORTUNITY_RULE_REGISTRY = Object.freeze({
  'check-handling': checkHandlingRule,
  check: checkRule,
  capture: captureRule,
  'capture-and-exchange': captureAndExchangeRule,
  threat: threatRule,
  'material-in-danger': materialInDangerRule,
  development: developmentRule,
  'pawn-spacing-advantage': pawnSpacingAdvantageRule,
  // Reserved distinct slot for future topic.
  checkmate: makePendingDefinitionRule('checkmate', {
    conceptNote: 'Checkmate is a future topic and is not active in current levels.',
  }),
});

export function getRuleForTopicId(topicId) {
  return OPPORTUNITY_RULE_REGISTRY[topicId] || null;
}

export function hasRuleForTopicId(topicId) {
  return Object.prototype.hasOwnProperty.call(OPPORTUNITY_RULE_REGISTRY, topicId);
}
