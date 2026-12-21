import * as fs from 'fs';
import { z } from 'zod';

const NonEmptyString = z.string().min(1);

export interface ConfigBlockReaderProps {
  configFile?: string;
}

/**
 * Đọc giá trị block `<key>.<role>` từ file YAML cấu hình (regex/string parsing,
 * không cần thư viện YAML). Gần với logic `_role_block` của claude-setup.sh.
 */
export class ConfigBlockReader {
  private readonly configFile: string;

  constructor(props: ConfigBlockReaderProps = {}) {
    this.configFile =
      props.configFile ?? '.github/workflows/config/sdlc.config.yml';
  }

  readBlock(key: string, role: string): string {
    NonEmptyString.parse(key);
    NonEmptyString.parse(role);

    if (!fs.existsSync(this.configFile)) {
      return '';
    }

    const content = fs.readFileSync(this.configFile, 'utf8');
    const lines = content.split(/\r?\n/);
    const pattern = new RegExp(`^\\s{2}${role}:\\s*`);

    for (const line of lines) {
      if (pattern.test(line)) {
        const value = line
          .replace(/^\s{2}[^:]+:\s*/, '')
          .replace(/^"/, '')
          .replace(/"$/, '')
          .trim()
          .replace(/\r/g, '');
        return value;
      }
    }

    return '';
  }

  readPlugins(role: string): string {
    return this.readBlock('plugins', role);
  }

  readSkills(role: string): string {
    return this.readBlock('skills', role);
  }
}
