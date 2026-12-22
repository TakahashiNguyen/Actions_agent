import { z } from 'zod';

export interface SetupResultProps {
  role: string;
  success: boolean;
  installedPlugins: string[];
  checkedSkills: string[];
  warnings: string[];
  errors: string[];
}

export const SetupResultSchema = z.object({
  role: z.string().min(1),
  success: z.boolean(),
  installedPlugins: z.array(z.string()),
  checkedSkills: z.array(z.string()),
  warnings: z.array(z.string()),
  errors: z.array(z.string()),
});

/**
 * Kết quả thiết lập Claude cho một role: danh sách plugin đã cài, skill đã kiểm tra,
 * cùng cảnh báo và lỗi thu thập được trong quá trình chạy.
 */
export class SetupResult {
  private readonly role: string;
  private readonly success: boolean;
  private readonly installedPlugins: string[];
  private readonly checkedSkills: string[];
  private readonly warnings: string[];
  private readonly errors: string[];

  constructor(props: SetupResultProps) {
    const parsed = SetupResultSchema.parse(props);
    this.role = parsed.role;
    this.success = parsed.success;
    this.installedPlugins = parsed.installedPlugins;
    this.checkedSkills = parsed.checkedSkills;
    this.warnings = parsed.warnings;
    this.errors = parsed.errors;
  }

  getRole(): string {
    return this.role;
  }
  isSuccess(): boolean {
    return this.success;
  }
  getInstalledPlugins(): string[] {
    return this.installedPlugins;
  }
  getCheckedSkills(): string[] {
    return this.checkedSkills;
  }
  getWarnings(): string[] {
    return this.warnings;
  }
  getErrors(): string[] {
    return this.errors;
  }

  toJSON(): unknown {
    return SetupResultSchema.parse({
      role: this.role,
      success: this.success,
      installedPlugins: this.installedPlugins,
      checkedSkills: this.checkedSkills,
      warnings: this.warnings,
      errors: this.errors,
    });
  }
}
