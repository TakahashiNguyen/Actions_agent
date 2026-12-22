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

/** Helper: lấy giá trị key đơn giản từ nội dung YAML (không có nested block) */
function getSimpleKey(content: string, key: string): string | null {
  const regex = new RegExp(`^${key}:[[:space:]]*([^#]*)$`, 'm');
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

/** Helper: parse chuỗi list cách bằng khoảng trắng (có thể có dấu kép) */
function parseStringList(value: string): string[] {
  if (!value) return [];
  // Xử lý dấu kép và tách bằng khoảng trắng
  const cleaned = value.replace(/^"|"$/g, '').trim();
  return cleaned.split(/\s+/).filter(s => s.length > 0);
}

/** Helper: tìm block role trong content YAML */
function findRoleBlocks(content: string): RegExpMatchArray[] {
  const roleRegex = /^ {2}(\w+):[\s\S]*?(?=^ {2}\w+:|$)/gm;
  const blocks: RegExpMatchArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = roleRegex.exec(content)) !== null) {
    blocks.push(match);
  }
  return blocks;
}

/** Phân tích models_override và skills/plugins cho từng role */
function parseRoleBlocks(content: string): {
  modelsOverride: Record<string, string>;
  skills: Record<string, string[]>;
  plugins: Record<string, string[]>;
} {
  const modelsOverride: Record<string, string> = {};
  const skills: Record<string, string[]> = {};
  const plugins: Record<string, string[]> = {};

  const blocks = findRoleBlocks(content);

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

    // skills cho role (tìm trong block role hiện tại)
    const roleSkillsRegex = new RegExp(
      `^  ${role}:[\\s\\S]*?skills:[[:space:]]*([^#]*)$`,
      'm',
    );
    const skillsMatch = content.match(roleSkillsRegex);
    if (skillsMatch && skillsMatch[1]) {
      skills[role] = parseStringList(skillsMatch[1]);
    }

    // plugins cho role
    const rolePluginsRegex = new RegExp(
      `^  ${role}:[\\s\\S]*?plugins:[[:space:]]*([^#]*)$`,
      'm',
    );
    const pluginsMatch = content.match(rolePluginsRegex);
    if (pluginsMatch && pluginsMatch[1]) {
      plugins[role] = parseStringList(pluginsMatch[1]);
    }
  }

  return { modelsOverride, skills, plugins };
}

export class ConfigReader {
  /** Override cho test (mặc định null -> tự resolve). */
  private static configPathOverrideValue: string | null = null;

  /** Đường dẫn đến file config (tự fallback nếu process.cwd() không phải repo root, ví dụ bundle artifact). */
  static get configPath(): string {
    if (this.configPathOverrideValue !== null) {
      return this.configPathOverrideValue;
    }
    const candidates = [
      path.resolve(process.cwd(), CONFIG_FILE),
      path.resolve(__dirname, '..', CONFIG_FILE), // bundle/workflow-src -> .github/config
      path.resolve(__dirname, '..', '..', CONFIG_FILE), // dist -> .github/config
    ];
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
      defaultModel: getSimpleKey(content, 'default_model') ?? 'auto',
      modelsOverride: {},
      maxTurns: (() => {
        const v = getSimpleKey(content, 'max_turns');
        return v !== undefined && v !== null ? parseInt(v, 10) : 40;
      })(),
      timeoutMinutes: (() => {
        const v = getSimpleKey(content, 'timeout_minutes');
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
    return parseRoleBlocks(content);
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
    const v = getSimpleKey(content, 'merge_base_branch');
    return v ?? null;
  }
}
