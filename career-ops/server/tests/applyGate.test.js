import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../seed.js';
import {
  readMinScoreToApply, requiredMatchScore, checkMinScoreToApply,
  MIN_SCORE_TO_APPLY_MIN, MIN_SCORE_TO_APPLY_MAX,
} from '../services/applyGate.js';

// Collects warnings instead of printing them.
function recorder() {
  const lines = [];
  return { log: { warn: (line) => lines.push(line) }, lines };
}

const read = (settings) => {
  const { log, lines } = recorder();
  return { value: readMinScoreToApply(settings, log), warnings: lines };
};

describe('readMinScoreToApply', () => {
  it('has the documented default of 4.0 inside the 0–5 range', () => {
    assert.equal(DEFAULTS.min_score_to_apply, 4.0);
    assert.equal(MIN_SCORE_TO_APPLY_MIN, 0);
    assert.equal(MIN_SCORE_TO_APPLY_MAX, 5);
  });

  it('returns a number between 0 and 5 unchanged, without a warning', () => {
    for (const n of [0, 0.1, 2.5, 4, 4.0, 5]) {
      assert.deepEqual(read({ min_score_to_apply: n }), { value: n, warnings: [] }, String(n));
    }
  });

  it('accepts a numeric string', () => {
    assert.deepEqual(read({ min_score_to_apply: '3.5' }), { value: 3.5, warnings: [] });
  });

  it('falls back to the default and warns when the setting is missing', () => {
    for (const settings of [{}, undefined, null, { min_score_to_apply: undefined }]) {
      const { value, warnings } = read(settings);
      assert.equal(value, 4.0);
      assert.equal(warnings.length, 1);
    }
  });

  it('falls back to the default and warns when the value is not a number', () => {
    for (const bad of [null, Number.NaN, Number.POSITIVE_INFINITY, 'high', '', '  ', true, [4], { n: 4 }]) {
      const { value, warnings } = read({ min_score_to_apply: bad });
      assert.equal(value, 4.0, `value ${JSON.stringify(bad)}`);
      assert.equal(warnings.length, 1, `warnings ${JSON.stringify(bad)}`);
    }
  });

  it('falls back to the default and warns when the value is out of range', () => {
    for (const bad of [-0.1, -1, 5.1, 80, 100]) {
      const { value, warnings } = read({ min_score_to_apply: bad });
      assert.equal(value, 4.0, String(bad));
      assert.equal(warnings.length, 1, String(bad));
    }
  });

  it('names the setting, the rejected value, the range and the default in the warning', () => {
    const { warnings } = read({ min_score_to_apply: 'high' });
    assert.match(warnings[0], /min_score_to_apply="high"/);
    assert.match(warnings[0], /between 0 and 5/);
    assert.match(warnings[0], /default 4/);
  });

  it('warns through console by default', () => {
    const original = console.warn;
    const lines = [];
    console.warn = (line) => lines.push(line);
    try {
      assert.equal(readMinScoreToApply({}), 4.0);
    } finally {
      console.warn = original;
    }
    assert.equal(lines.length, 1);
  });
});

describe('requiredMatchScore', () => {
  it('scales the 0–5 threshold to the 0–100 match score', () => {
    assert.equal(requiredMatchScore(4.0), 80);
    assert.equal(requiredMatchScore(3.0), 60);
    assert.equal(requiredMatchScore(0), 0);
    assert.equal(requiredMatchScore(5), 100);
  });

  it('gives a clean number for a fractional threshold', () => {
    assert.equal(requiredMatchScore(3.3), 66);
    assert.equal(requiredMatchScore(4.25), 85);
    assert.equal(requiredMatchScore(0.1), 2);
  });
});

describe('checkMinScoreToApply', () => {
  const silent = { warn() {} };
  const check = (score, settings) => checkMinScoreToApply(score, settings, silent);

  it('lets a job through at or above the scaled threshold and skips it below', () => {
    const settings = { min_score_to_apply: 4.0 };
    assert.deepEqual(check(80, settings), { eligible: true, matchScore: 80, minScoreToApply: 4, requiredMatchScore: 80 });
    assert.equal(check(100, settings).eligible, true);
    assert.equal(check(79, settings).eligible, false);
    assert.equal(check(0, settings).eligible, false);
  });

  it('lets every job through at 0 and only a perfect match at 5', () => {
    assert.equal(check(0, { min_score_to_apply: 0 }).eligible, true);
    assert.equal(check(99, { min_score_to_apply: 5 }).eligible, false);
    assert.equal(check(100, { min_score_to_apply: 5 }).eligible, true);
  });

  it('uses the default threshold when the setting is invalid', () => {
    for (const bad of [undefined, null, 'high', -1, 42]) {
      const result = check(79, { min_score_to_apply: bad });
      assert.equal(result.minScoreToApply, 4.0, String(bad));
      assert.equal(result.requiredMatchScore, 80, String(bad));
      assert.equal(result.eligible, false, String(bad));
    }
    assert.equal(check(80, {}).eligible, true);
  });

  it('treats a missing or non-numeric match score as 0', () => {
    for (const score of [undefined, null, Number.NaN, 'high']) {
      const result = check(score, { min_score_to_apply: 4.0 });
      assert.equal(result.matchScore, 0, String(score));
      assert.equal(result.eligible, false, String(score));
      assert.equal(check(score, { min_score_to_apply: 0 }).eligible, true, String(score));
    }
  });
});
