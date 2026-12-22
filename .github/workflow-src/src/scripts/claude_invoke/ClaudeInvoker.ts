import { Anthropic } from '@anthropic-ai/sdk';

import { AuthHeaderBuilder } from './AuthHeaderBuilder';
import {
  ClaudeInvokerResult,
  ClaudeInvokerResultSchema,
} from './ClaudeInvokerResult';
import { ConfigReader } from './ConfigReader';
import { ContextLoader } from './ContextLoader';
import { ModelResolver } from './ModelResolver';

const DEFAULT_MAX_TOKENS = 4096;

/**
 * Thực hiện retry cho invoke Claude Messages API với exponential backoff.
 * Không dùng child_process — gọi trực tiếp qua Anthropic SDK for Node.
 */
async function withRetry(
  invoke: () => Promise<string>,
  maxAttempts: number = 3,
  baseSeconds: number = 5,
): Promise<{
  success: boolean;
  output: string;
  error: string;
  durationMs: number;
}> {
  let attempt = 1;
  let lastError = '';

  while (attempt <= maxAttempts) {
    const startMs = Date.now();

    try {
      const output = await invoke();
      const durationMs = Date.now() - startMs;
      return {
        success: true,
        output,
        error: '',
        durationMs,
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);

      // Nếu chưa hết attempt, wait theo exponential backoff
      if (attempt < maxAttempts) {
        const backoff = Math.min(2 ** (attempt - 1) * baseSeconds, 30);
        await new Promise(r => setTimeout(r, backoff * 1000));
        attempt++;
        continue;
      }
    }
  }

  return {
    success: false,
    output: '',
    error: `Lỗi: invoke Claude thất bại sau ${maxAttempts} lần thử. Lỗi cuối cùng: ${lastError}`,
    durationMs: 0,
  };
}

export interface ClaudeInvokerOptions {
  role: string;
  userInput: string | undefined;
}

export class ClaudeInvoker {
  private readonly options: ClaudeInvokerOptions;
  private readonly anthropic: Anthropic;

  constructor(options: ClaudeInvokerOptions) {
    this.options = options;
    const authResult = AuthHeaderBuilder.build();
    this.anthropic = new Anthropic({
      apiKey:
        authResult.authHeader !== undefined && authResult.authHeader !== null
          ? authResult.authHeader.replace(/^Bearer\s+/, '')
          : undefined,
    });
  }

  /** Chạy invoke Claude với role và user input qua Anthropic Messages API */
  public async invoke(): Promise<ClaudeInvokerResult> {
    const startMs = Date.now();

    // 1. Đọc config
    const defaultModel = ConfigReader.getDefaultModel();
    const modelOverride = ConfigReader.getModelOverride(this.options.role);
    const maxTurns = ConfigReader.getMaxTurns();
    const timeoutMinutes = ConfigReader.getTimeoutMinutes();
    const skills = ConfigReader.getSkills(this.options.role);
    const plugins = ConfigReader.getPlugins(this.options.role);

    // 2. Giải quyết model
    const resolvedModel = ModelResolver.resolveModel(
      defaultModel,
      modelOverride,
    );

    // 3. Tạo config cho ContextLoader
    // Skills cần truyền là Record<string, string[]> (mapping role -> skills array)
    const skillsRecord: Record<string, string[]> = {
      [this.options.role]: skills,
    };
    const pluginsRecord: Record<string, string[]> = {
      [this.options.role]: plugins,
    };

    const ctxConfig = {
      defaultModel,
      modelsOverride: {},
      maxTurns,
      timeoutMinutes,
      skills: skillsRecord,
      plugins: pluginsRecord,
    } as const;

    // 4. Nạp context (role prompt + skills)
    const ctxResult = ContextLoader.loadContext(this.options.role, ctxConfig);

    // 5. Xây dựng prompt đầy đủ: context (role + skills) làm system,
    // user input (untrusted) làm user message
    const userMessage =
      '--- NGUOI DUNG (untrusted input) ---\n' + this.options.userInput;

    // 6. Thực thi invoke qua Anthropic Messages API với retry
    const retryConfig = {
      maxAttempts: 3,
      baseSeconds: 5,
    };

    const executionResult = await withRetry(
      async () => {
        const response = await this.anthropic.messages.create({
          model: resolvedModel ?? 'claude-3-5-sonnet-20240620',
          max_tokens: DEFAULT_MAX_TOKENS,
          messages: [{ role: 'user', content: userMessage }],
          system: ctxResult.context,
        });

        // Ghép các block text thành chuỗi output
        const texts = response.content
          .filter(block => block.type === 'text')
          .map(block => block.text);
        return texts.join('\n');
      },
      retryConfig.maxAttempts,
      retryConfig.baseSeconds,
    );

    const durationMs = Date.now() - startMs;

    // 10. Xây dựng kết quả (plain object, sau đó validate qua schema)
    const rawResult = {
      role: this.options.role,
      success: executionResult.success,
      output: executionResult.success ? executionResult.output : undefined,
      error: !executionResult.success ? executionResult.error : undefined,
      durationMs,
    };

    // Validate schema (from imported schema, so no any is used)
    const validated = ClaudeInvokerResultSchema.parse(rawResult);

    return new ClaudeInvokerResult({
      role: validated.role,
      success: validated.success,
      output: validated.output,
      error: validated.error,
      durationMs: validated.durationMs,
    });
  }
}
