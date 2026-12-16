import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scoreJob, parseCvSkills } from '../services/matcher.js';

const BACKEND_PROFILE = {
  target_roles: {
    primary: ['Senior Backend Engineer'],
  },
};

const MIXED_PROFILE = {
  target_roles: {
    primary: ['Senior Backend Engineer', 'Senior Full Stack Engineer'],
    archetypes: [{ name: 'Platform Engineer' }],
  },
};

// Only the title carries signal: no description, location, date or CV skills,
// so the score is the title points plus 20 when the title has a seniority word.
const score = (title, profile) => scoreJob({ title }, profile, []).score;
const reasons = (title, profile) => scoreJob({ title }, profile, []).reasons;
const roleReason = (title, profile) => reasons(title, profile).find(r => r.startsWith('Role match'));

describe('title match', () => {
  it('gives full points when every non-level word of the role is in the title', () => {
    assert.equal(score('Backend Engineer', BACKEND_PROFILE), 35);
    assert.equal(score('Senior Backend Engineer', BACKEND_PROFILE), 55);
    assert.equal(roleReason('Senior Backend Engineer', BACKEND_PROFILE), 'Role match: senior backend engineer');
  });

  it('ignores level words, so another level still matches the role', () => {
    assert.equal(score('Staff Backend Engineer', BACKEND_PROFILE), 55);
    assert.equal(score('Backend Engineer', BACKEND_PROFILE), 35);
  });

  it('does not match "Senior Data Engineer" to "Senior Backend Engineer" on the shared words', () => {
    assert.equal(roleReason('Senior Data Engineer', BACKEND_PROFILE), undefined);
    assert.equal(score('Senior Data Engineer', BACKEND_PROFILE), 20);
    assert.ok(score('Senior Data Engineer', BACKEND_PROFILE) < score('Backend Engineer', BACKEND_PROFILE));
    assert.ok(score('Senior Data Engineer', BACKEND_PROFILE) < score('Senior Backend Engineer', BACKEND_PROFILE));
  });

  it('gives no title points when only role nouns are shared', () => {
    for (const title of ['Software Engineer', 'DevOps Engineer', 'Engineering Manager', 'QA Automation Engineer']) {
      assert.equal(roleReason(title, MIXED_PROFILE), undefined, title);
      assert.equal(score(title, MIXED_PROFILE), 0, title);
    }
  });

  it('does not give "Backend Account Manager" a full match', () => {
    assert.equal(roleReason('Backend Account Manager', BACKEND_PROFILE), 'Role match: backend');
    assert.equal(score('Backend Account Manager', BACKEND_PROFILE), 10);
  });

  it('does not let an "AI Engineer" role match every engineer title', () => {
    const profile = { target_roles: { primary: ['AI Engineer'] } };
    for (const title of ['Backend Engineer', 'Data Engineer', 'Maintenance Engineer', 'Software Engineer']) {
      assert.equal(score(title, profile), 0, title);
    }
    for (const title of ['AI Engineer', 'AI/ML Engineer', 'AI Engineers']) {
      assert.equal(score(title, profile), 35, title);
    }
  });

  it('matches whole words only', () => {
    const profile = { target_roles: { primary: ['Data Engineer'] } };
    assert.equal(score('Metadata Engineer', profile), 0);
    assert.equal(score('Data Engineer', profile), 35);
    assert.equal(score('Backendless Engineer', BACKEND_PROFILE), 0);
  });

  it('accepts a plural s and treats engineering as engineer', () => {
    const profile = { target_roles: { primary: ['Data Engineer'] } };
    assert.equal(score('Data Engineers', profile), 35);
    assert.equal(score('Data Engineering Lead', profile), 55);
  });

  it('ignores stop words in the role and escapes regex characters', () => {
    assert.equal(score('Payments Engineer', { target_roles: { primary: ['Engineer for Payments'] } }), 35);
    const dotted = { target_roles: { primary: ['Node.js Engineer'] } };
    assert.equal(score('Node.js Engineer', dotted), 35);
    assert.equal(score('Nodexjs Engineer', dotted), 0);
    assert.equal(score('C++ Developer', { target_roles: { primary: ['C++ Developer'] } }), 35);
  });

  it('gives 20 points for two distinctive words and 10 for one when no role matches fully', () => {
    assert.equal(roleReason('Full Stack Developer', MIXED_PROFILE), 'Role match: full, stack');
    assert.equal(score('Full Stack Developer', MIXED_PROFILE), 20);
    assert.equal(score('Backend Developer', MIXED_PROFILE), 10);
    assert.equal(score('Stack Developer', MIXED_PROFILE), 10);
    assert.equal(score('Product Designer', MIXED_PROFILE), 0);
  });

  it('counts a distinctive word once even when several roles contain it', () => {
    const profile = { target_roles: { primary: ['Backend Engineer', 'Backend Developer'] } };
    assert.equal(score('Backend Account Manager', profile), 10);
  });

  it('reads archetype names as roles', () => {
    assert.equal(score('Platform Engineer', MIXED_PROFILE), 35);
    assert.equal(roleReason('Platform Engineer', MIXED_PROFILE), 'Role match: platform engineer');
  });

  it('scores without target roles and still disqualifies junior titles', () => {
    assert.equal(score('Backend Engineer', {}), 0);
    assert.deepEqual(scoreJob({ title: 'Junior Backend Engineer' }, BACKEND_PROFILE, []), {
      score: 0,
      reasons: ['Disqualified: junior'],
    });
  });

  it('ranks real matches above look-alike titles', () => {
    const titles = ['Senior Data Engineer', 'Senior Backend Engineer', 'Backend Engineer', 'Product Designer'];
    const ranked = [...titles].sort((a, b) => score(b, BACKEND_PROFILE) - score(a, BACKEND_PROFILE));
    assert.deepEqual(ranked, ['Senior Backend Engineer', 'Backend Engineer', 'Senior Data Engineer', 'Product Designer']);
  });
});

describe('parseCvSkills', () => {
  const EXPERIENCE = '## Experience\n### Engineer, Example Works\n- Built billing services.\n';

  it('reads a section that ends at the next "## " heading', () => {
    const md = `# Alex Sample\n\n## Skills\nTypeScript, Node.js\nPostgreSQL | Redis\n\n${EXPERIENCE}`;
    assert.deepEqual(parseCvSkills(md), ['typescript', 'node.js', 'postgresql', 'redis']);
  });

  it('reads Skills as the last section, with and without a trailing newline', () => {
    const body = '# Alex Sample\n\n## Experience\n- Built billing services.\n\n## Skills\nTypeScript, Go\nDocker';
    const expected = ['typescript', 'go', 'docker'];
    assert.deepEqual(parseCvSkills(body), expected);
    assert.deepEqual(parseCvSkills(`${body}\n`), expected);
  });

  it('reads a section that holds capital Z in the middle of the text', () => {
    const md = `## Skills\nTypeScript, Zod, Zustand\nZookeeper, React\nGo\n\n${EXPERIENCE}`;
    assert.deepEqual(parseCvSkills(md), ['typescript', 'zod', 'zustand', 'zookeeper', 'react', 'go']);
  });

  it('reads files with CRLF line endings', () => {
    const md = `# Alex Sample\r\n\r\n## Skills\r\nTypeScript, Zod\r\nRedis\r\n\r\n${EXPERIENCE.replace(/\n/g, '\r\n')}`;
    assert.deepEqual(parseCvSkills(md), ['typescript', 'zod', 'redis']);
    assert.deepEqual(parseCvSkills('## Skills\r\nGo, Rust\r\n'), ['go', 'rust']);
  });

  it('does not take the extra words of the heading as skills', () => {
    const md = `## Skills & Tools\nTypeScript, Docker\n\n${EXPERIENCE}`;
    assert.deepEqual(parseCvSkills(md), ['typescript', 'docker']);
  });

  it('returns an empty list when there is no Skills section', () => {
    assert.deepEqual(parseCvSkills(`# Alex Sample\n\n${EXPERIENCE}`), []);
    assert.deepEqual(parseCvSkills('## Skillset\nTypeScript'), []);
    assert.deepEqual(parseCvSkills(''), []);
    assert.deepEqual(parseCvSkills(undefined), []);
  });

  it('stops at the next "## " heading and ignores the sections around it', () => {
    const md = `## Summary\nZealous builder, Zen coder\n\n## Skills\nGo\n\n## Experience\nRust, Python\n\n## Education\nBSc\n`;
    assert.deepEqual(parseCvSkills(md), ['go']);
  });

  it('keeps a deeper sub-heading inside the section', () => {
    assert.deepEqual(parseCvSkills('## Skills\n### Backend\nGo\n### Data\nSQL\n## Education\nBSc'), ['backend', 'go', 'data', 'sql']);
  });

  it('splits on every separator, strips markup, lowercases and drops one-letter entries', () => {
    const md = '## Skills\n**TypeScript**, Go | Rust · Python • C\n#Hash\n';
    assert.deepEqual(parseCvSkills(md), ['typescript', 'go', 'rust', 'python', 'hash']);
  });

  it('ignores a byte order mark at the start of the file', () => {
    assert.deepEqual(parseCvSkills('﻿## Skills\nGo, Rust'), ['go', 'rust']);
  });
});
