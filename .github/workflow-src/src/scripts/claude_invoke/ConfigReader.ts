import * as fs from 'fs';
import * as path from 'path';

const CONFIG_FILE = '.github/config/sdlc.config.yml';

export interface ConfigReaderConfig {
  defaultModel: string;
  modelsOverride: Record<string, string>;
  maxTurns: number;
  timeoutMinutes: number;
  skills: Record<string, string[]>;
  plugins: Record<string, string[]>;
}

export class ConfigReader {
  /** Helper: lấy giá trị key đơn giản từ nội dung YAML (không có nested block) */
  private static getSimpleKey(content: string, key: string): string | null {
    const regex = new RegExp(`^${key}:[[:space:]]*([^#]*)$`, 'm');
    const match = content.match(regex);
    return match ? match[1].trim() : null;
  }

  /** Helper: parse chuỗi list cách bằng khoảng trắng (có thể có dấu kép) */
  private static parseStringList(value: string): string[] {
    if (!value) return [];
    // Xử lý dấu kép và tách bằng khoảng trắng
    const cleaned = value.replace(/^"|"$/g, '').trim();
    return cleaned.split(/\s+/).filter(s => s.length > 0);
  }

  /** Helper: tìm block role trong content YAML */
  private static findRoleBlocks(content: string): RegExpMatchArray[] {
    const roleRegex = /^ {2}(\w+):[\s\S]*?(?=^ {2}\w+:|$)/gm;
    const blocks: RegExpMatchArray[] = [];
    let match: RegExpExecArray | null;
    while ((match = roleRegex.exec(content)) !== null) {
      blocks.push(match);
    }
    return blocks;
  }

  /** Phân tích models_override và skills/plugins cho từng role */
  private static parseRoleBlocks(content: string): {
    modelsOverride: Record<string, string>;
    skills: Record<string, string[]>;
    plugins: Record<string, string[]>;
  } {
    const modelsOverride: Record<string, string> = {};
    const skills: Record<string, string[]> = {};
    const plugins: Record<string, string[]> = {};

    const blocks = this.findRoleBlocks(content);

    for (const block of blocks) {
      const role = String(block[1]);
      const blockText = String(block[0]);

      // models_override cho role - tìm dòng "model: value" bên trong block role
      const modelRegex = /^ {4}model:\s*([^\s#]+)/gm;
      let modelMatch: RegExpExecArray | null;
      while ((modelMatch = modelRegex.exec(blockText)) !== null) {
        // value có thể trong dấu kép
        const val = modelMatch[1].replace(/^"|"$/g, '').trim();
        if (val && val !== 'auto') {
          modelsOverride[role] = val;
        }
      }

      // Escape role name for safe regex interpolation (prevents injection)
      const safeRole = role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // skills cho role (tìm trong block role hiện tại)
      const roleSkillsRegex = new RegExp(
        `^  ${safeRole}:[\\s\\S]*?skills:[[:space:]]*([^#]*)$`,
        'm',
      );
      const skillsMatch = content.match(roleSkillsRegex);
      if (skillsMatch && skillsMatch[1]) {
        skills[role] = this.parseStringList(skillsMatch[1]);
      }

      // plugins cho role
      const rolePluginsRegex = new RegExp(
        `^  ${safeRole}:[\\s\\S]*?plugins:[[:space:]]*([^#]*)$`,
        'm',
      );
      const pluginsMatch = content.match(rolePluginsRegex);
      if (pluginsMatch && pluginsMatch[1]) {
        plugins[role] = this.parseStringList(pluginsMatch[1]);
      }
    }

    return { modelsOverride, skills, plugins };
  }
  /** Override cho test (mặc định null -> tự resolve). */
  private static configPathOverrideValue: string | null = null;

  /** Đường dẫn đến file config (tự fallback nếu process.cwd() không phải repo root, ví dụ bundle artifact). */
  static get configPath(): string {
    if (this.configPathOverrideValue !== null) {
      return this.configPathOverrideValue;
    }
    const candidates: string[] = [
      // Repo root (process.cwd() = root, vd chạy CLI từ root hoặc job không set cwd)
      path.resolve(process.cwd(), CONFIG_FILE),
      // GITHUB_WORKSPACE (GitHub Actions luôn set env này tới root repo)
    ];
    if (process.env.GITHUB_WORKSPACE !== undefined) {
      candidates.push(path.resolve(process.env.GITHUB_WORKSPACE, CONFIG_FILE));
    }
    // Bundle/dist/source: leo __dirname tới từng cấp để tìm .github/config
    let dir = __dirname;
    for (let depth = 0; depth < 6; depth += 1) {
      candidates.push(path.resolve(dir, CONFIG_FILE));
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }

    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        /* bỏ qua lỗi truy cập */
      }
    }
    return path.resolve(process.cwd(), CONFIG_FILE);
  }

  static set configPath(value: string) {
    this.configPathOverrideValue = value;
  }

  /** Đọc và parse file YAML đơn giản bằng regex/string */
  private static parseConfig(): ConfigReaderConfig {
    const content = fs.readFileSync(ConfigReader.configPath, 'utf-8');

    return {
      defaultModel: this.getSimpleKey(content, 'default_model') ?? 'auto',
      modelsOverride: {},
      maxTurns: (() => {
        const v = this.getSimpleKey(content, 'max_turns');
        return v !== undefined && v !== null ? parseInt(v, 10) : 40;
      })(),
      timeoutMinutes: (() => {
        const v = this.getSimpleKey(content, 'timeout_minutes');
        return v !== undefined && v !== null ? parseInt(v, 10) : 30;
      })(),
      skills: {},
      plugins: {},
    };
  }

  /** Phân tích đầy đủ config để lấy modelsOverride, skills, plugins */
  private static parseFullConfig(): {
    modelsOverride: Record<string, string>;
    skills: Record<string, string[]>;
    plugins: Record<string, string[]>;
  } {
    const content = fs.readFileSync(ConfigReader.configPath, 'utf-8');
    return this.parseRoleBlocks(content);
  }

  /** Lấy default model từ config */
  public static getDefaultModel(): string {
    const config = this.parseConfig();
    return config.defaultModel;
  }

  /** Lấy model override cho role cụ thể */
  public static getModelOverride(role: string): string | null {
    const { modelsOverride } = this.parseFullConfig();
    return modelsOverride[role] || null;
  }

  /** Lấy max_turns từ config */
  public static getMaxTurns(): number {
    const config = this.parseConfig();
    return config.maxTurns;
  }

  /** Lấy timeout_minutes từ config */
  public static getTimeoutMinutes(): number {
    const config = this.parseConfig();
    return config.timeoutMinutes;
  }

  /** Lấy skills cho role */
  public static getSkills(role: string): string[] {
    const { skills } = this.parseFullConfig();
    return skills[role] !== undefined ? skills[role] : [];
  }

  /** Lấy plugins cho role */
  public static getPlugins(role: string): string[] {
    const { plugins } = this.parseFullConfig();
    return plugins[role] !== undefined ? plugins[role] : [];
  }

  /** Lấy branch đích cho lệnh /merge (được ghi đè bằng merge_base_branch trong config, rỗng -> default_branch). */
  public static getMergeBaseBranch(): string | null {
    const content = fs.readFileSync(ConfigReader.configPath, 'utf-8');
    const v = this.getSimpleKey(content, 'merge_base_branch');
    return v ?? null;
  }
}
