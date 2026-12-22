import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SkillChecker } from '../../src/scripts/claude_setup/SkillChecker';

describe('SkillChecker', () => {
  const DIR = '/tmp/sdlc-skills-test';

  beforeEach(() => {
    delete process.env.SDLC_SKIP_SKILL_CHECK;
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(DIR, { recursive: true });
  });

  afterEach(() => {
    delete process.env.SDLC_SKIP_SKILL_CHECK;
    fs.rmSync(DIR, { recursive: true, force: true });
  });

  it('trả exists true cho skill có file .md', () => {
    fs.writeFileSync(`${DIR}/reviewer.md`, '# reviewer');
    const c = new SkillChecker({ skillsDir: DIR });
    const { results, skipped } = c.check(['reviewer', 'missing'], 'architect');
    expect(skipped).toBe(false);
    expect(results).toEqual([
      { skill: 'reviewer', file: `${DIR}/reviewer.md`, exists: true },
      { skill: 'missing', file: `${DIR}/missing.md`, exists: false },
    ]);
  });

  it('bỏ qua khi SDLC_SKIP_SKILL_CHECK=1', () => {
    process.env.SDLC_SKIP_SKILL_CHECK = '1';
    const c = new SkillChecker({ skillsDir: DIR });
    const { results, skipped } = c.check(['reviewer'], 'architect');
    expect(skipped).toBe(true);
    expect(results).toEqual([]);
  });

  it('chống skills chứa phần tử rỗng và role rỗng', () => {
    const c = new SkillChecker({ skillsDir: DIR });
    expect(() => c.check([''], 'architect')).toThrow();
    expect(() => c.check(['a'], '')).toThrow();
  });

  it('dùng skillsDir mặc định khi không truyền props', () => {
    const c = new SkillChecker();
    expect(c.check([], 'architect')).toHaveProperty('results');
  });
});
