import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';

const NonEmptyString = z.string().min(1);

export interface SkillCheckResult {
  skill: string;
  file: string;
  exists: boolean;
}

export interface SkillCheckerProps {
  skillsDir?: string;
}

/**
 * Kiểm tra sự tồn tại file `.md` của từng skill trong skills dir.
 * Hỗ trợ bypass bằng env `SDLC_SKIP_SKILL_CHECK=1`.
 */
export class SkillChecker {
  private readonly skillsDir: string;

  constructor(props: SkillCheckerProps = {}) {
    this.skillsDir = props.skillsDir ?? '.github/workflows/skills';
  }

  check(
    skills: string[],
    role: string,
  ): { results: SkillCheckResult[]; skipped: boolean } {
    z.array(z.string().min(1)).parse(skills);
    NonEmptyString.parse(role);

    if (process.env.SDLC_SKIP_SKILL_CHECK === '1') {
      console.log(
        `::group::Bỏ qua kiểm tra skill cho role ${role} (SDLC_SKIP_SKILL_CHECK=1)`,
      );
      console.log('::endgroup::');
      return { results: [], skipped: true };
    }

    console.log(
      `::group::Kiểm tra skill cho role ${role}: ${skills.join(' ')}`,
    );
    const results: SkillCheckResult[] = [];

    for (const skill of skills) {
      const file = path.join(this.skillsDir, `${skill}.md`);
      const exists = fs.existsSync(file);

      if (exists) {
        console.log(`OK: skill '${skill}' tồn tại tại ${file}`);
      } else {
        console.error(
          `::warning::Skill '${skill}' không tìm thấy tại ${file} (bỏ qua)`,
        );
      }

      results.push({ skill, file, exists });
    }

    console.log('::endgroup::');
    return { results, skipped: false };
  }
}
