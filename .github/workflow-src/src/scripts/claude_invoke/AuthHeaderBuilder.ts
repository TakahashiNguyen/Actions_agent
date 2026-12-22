export interface AuthHeaderBuilderResult {
  authHeader: string | null;
  source: 'auth_token' | 'api_key' | 'none';
}

/** Xây dựng header authentication cho Claude Code CLI.
 *  Ưu tiên ANTHROPIC_AUTH_TOKEN, sau đó ANTHROPIC_API_KEY.
 *  KHÔNG bao giờ in token ra log (an toàn). */
export class AuthHeaderBuilder {
  private static readonly authTokenEnv = 'ANTHROPIC_AUTH_TOKEN';
  private static readonly apiKeyEnv = 'ANTHROPIC_API_KEY';

  /** Xây dựng header auth (Bearer token) hoặc trả về null nếu không có token.
   *  Trả về null thay vì chuỗi rỗng khi không có credential. */
  public static build(): AuthHeaderBuilderResult {
    // Ưu tiên ANTHROPIC_AUTH_TOKEN
    const authToken = process.env[this.authTokenEnv];
    if (
      authToken !== undefined &&
      authToken !== null &&
      authToken.trim().length > 0
    ) {
      const header = `Bearer ${authToken.trim()}`;
      return {
        authHeader: header,
        source: 'auth_token',
      };
    }

    // Thử ANTHROPIC_API_KEY
    const apiKey = process.env[this.apiKeyEnv];
    if (apiKey !== undefined && apiKey !== null && apiKey.trim().length > 0) {
      const header = `Bearer ${apiKey.trim()}`;
      return {
        authHeader: header,
        source: 'api_key',
      };
    }

    // Không có credential nào
    return {
      authHeader: null,
      source: 'none',
    };
  }
}
