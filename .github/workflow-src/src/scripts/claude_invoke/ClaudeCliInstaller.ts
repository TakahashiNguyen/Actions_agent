export interface ClaudeCliInstallerResult {
  installed: boolean;
  alreadyExists: boolean;
  error?: string;
}

/**
 * Đảm bảo Claude khả dụng qua Anthropic SDK in-process (`@anthropic-ai/sdk`).
 *
 * Invoke role đi qua SDK (không spawn CLI); riêng cài plugin dùng child_process
 * spawn `claude plugin install` (xem PluginInstaller trong claude_setup).
 * "Khả dụng" = package SDK giải quyết được (đã cài trong node_modules) và có
 * credential (ANTHROPIC_AUTH_TOKEN hoặc ANTHROPIC_API_KEY).
 */
export class ClaudeCliInstaller {
  private static readonly SDK_PACKAGE = '@anthropic-ai/sdk';

  /** Kiểm tra package SDK có giải quyết được không (pure Node, không child_process) */
  public static isClaudeAvailable(): boolean {
    try {
      require.resolve(ClaudeCliInstaller.SDK_PACKAGE);
      return true;
    } catch {
      return false;
    }
  }

  private static hasAuth(): boolean {
    const token = process.env.ANTHROPIC_AUTH_TOKEN;
    const key = process.env.ANTHROPIC_API_KEY;
    const hasToken =
      token !== undefined && token !== null && token.trim().length > 0;
    const hasKey = key !== undefined && key !== null && key.trim().length > 0;
    return hasToken || hasKey;
  }

  /**
   * "Cài" = xác nhận SDK sẵn sàng (không còn bước npm install global).
   * Trả về lỗi rõ ràng khi thiếu SDK hoặc thiếu credential.
   */
  public static async installViaNpm(): Promise<ClaudeCliInstallerResult> {
    if (!ClaudeCliInstaller.isClaudeAvailable()) {
      return {
        installed: false,
        alreadyExists: false,
        error: `Lỗi: không tìm thấy ${ClaudeCliInstaller.SDK_PACKAGE} trong node_modules`,
      };
    }

    if (!ClaudeCliInstaller.hasAuth()) {
      return {
        installed: false,
        alreadyExists: false,
        error:
          'Lỗi: thiếu ANTHROPIC_AUTH_TOKEN hoặc ANTHROPIC_API_KEY để gọi Claude',
      };
    }

    return { installed: true, alreadyExists: false, error: undefined };
  }

  /** Public method: đảm bảo Claude (SDK + auth) có sẵn */
  public static async ensureAvailable(): Promise<ClaudeCliInstallerResult> {
    if (
      ClaudeCliInstaller.isClaudeAvailable() &&
      ClaudeCliInstaller.hasAuth()
    ) {
      return { installed: false, alreadyExists: true, error: undefined };
    }
    return ClaudeCliInstaller.installViaNpm();
  }
}
