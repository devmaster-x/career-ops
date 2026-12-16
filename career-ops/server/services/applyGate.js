/**
 * applyGate.js — Decide whether a scored job may be applied to.
 *
 * The `min_score_to_apply` setting (default 4.0) is on the 0–5 scale of the
 * evaluation ("never apply below 4.0/5", README). Match scores from
 * matcher.js are 0–100, so the threshold is scaled before the comparison:
 * a job is eligible when match_score >= min_score_to_apply / 5 * 100
 * (4.0 ≡ 80, 3.0 ≡ 60, 0 lets every job through, 5 only a perfect match).
 *
 * A missing or invalid setting (not a finite number, or outside 0–5) falls
 * back to the default with a warning, so a bad value never switches the gate
 * off silently.
 */

import { DEFAULTS } from '../seed.js';
import { MATCH_SCORE_MAX } from './matcher.js';

export const MIN_SCORE_TO_APPLY_MIN = 0;
export const MIN_SCORE_TO_APPLY_MAX = 5;

function toNumber(value) {
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return value;
}

// Validated `min_score_to_apply` from the settings object, or the default.
export function readMinScoreToApply(settings, log = console) {
  const raw = settings?.min_score_to_apply;
  const value = toNumber(raw);
  if (typeof value === 'number' && Number.isFinite(value)
      && value >= MIN_SCORE_TO_APPLY_MIN && value <= MIN_SCORE_TO_APPLY_MAX) {
    return value;
  }
  log.warn(
    `[settings] min_score_to_apply=${JSON.stringify(raw)} is not a number between ` +
    `${MIN_SCORE_TO_APPLY_MIN} and ${MIN_SCORE_TO_APPLY_MAX}; using default ${DEFAULTS.min_score_to_apply}`
  );
  return DEFAULTS.min_score_to_apply;
}

// The 0–100 match score a job needs for a given 0–5 threshold (4.0 → 80).
export function requiredMatchScore(minScoreToApply) {
  const scaled = minScoreToApply * (MATCH_SCORE_MAX / MIN_SCORE_TO_APPLY_MAX);
  return Math.round(scaled * 100) / 100;
}

// Gate decision for one job: a missing or non-numeric match score counts as 0.
export function checkMinScoreToApply(matchScore, settings, log = console) {
  const minScoreToApply = readMinScoreToApply(settings, log);
  const required = requiredMatchScore(minScoreToApply);
  const score = Number.isFinite(matchScore) ? matchScore : 0;
  return {
    eligible: score >= required,
    matchScore: score,
    minScoreToApply,
    requiredMatchScore: required,
  };
}
