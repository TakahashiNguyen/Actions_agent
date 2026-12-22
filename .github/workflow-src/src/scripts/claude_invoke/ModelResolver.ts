export type ModelPreference = 'opus' | 'sonnet' | 'haiku' | 'auto';

export class ModelResolver {
  /** Danh sách biến env kiểm tra theo thứ tự ưu tiên */
  private static readonly DEFAULT_MODEL_ENV_VARS: readonly string[] = [
    'ANTHROPIC_DEFAULT_OPUS_MODEL',
    'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    'ANTHROPIC_MODEL',
  ];

  /** Giải quyết model:
   *  1. Model cụ thể từ config (models_override[role]) → trả về string
   *  2. Các biến ANTHROPIC_DEFAULT_* / ANTHROPIC_MODEL từ env
   *  3. Nếu không có model cụ thể nào → trả về null (không truyền --model) */
  public static resolveModel(
    configModel: string | null,
    roleOverride: string | null,
  ): string | null {
    // Ưu tiên model override cho role trong config
    if (
      roleOverride !== null &&
      roleOverride !== undefined &&
      roleOverride !== 'auto' &&
      roleOverride.length > 0
    ) {
      return roleOverride;
    }

    // Ưu tiên biến môi trường (lấy từ process.env)
    for (const envVar of ModelResolver.DEFAULT_MODEL_ENV_VARS) {
      const raw = process.env[envVar];
      if (raw !== undefined && raw !== null) {
        const value = raw.trim().replace(/^"|"$/g, '');
        if (value !== '' && value !== 'auto') {
          return value;
        }
      }
    }

    // Không có model cụ thể nào → trả null (CLI/gateway sẽ chọn mặc định)
    return null;
  }
}
