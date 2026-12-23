import { Anthropic } from '@anthropic-ai/sdk';
import type {
  MessageParam,
  Tool,
  ToolResultBlockParam,
} from '@anthropic-ai/sdk/resources/messages';

import { AuthHeaderBuilder } from './AuthHeaderBuilder';
import {
  ClaudeInvokerResult,
  type ClaudeInvokerResultProps,
  ClaudeInvokerResultSchema,
} from './ClaudeInvokerResult';
import { ConfigReader } from './ConfigReader';
import { ContextLoader } from './ContextLoader';
import { ModelResolver } from './ModelResolver';
import { ToolRunner } from './ToolRunner';

const DEFAULT_MAX_TOKENS = 4096;

export interface ClaudeInvokerOptions {
  role: string;
  userInput: string | undefined;
  allowedPaths?: Set<string>;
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

  /**
   * Convert unknown input to Record<string, unknown> safely.
   * Avoids inner function declaration and type assertions in hot path.
   */
  private static toRecord(input: unknown): Record<string, unknown> {
    if (input === null || input === undefined || typeof input !== 'object') {
      return {};
    }
    const result: Record<string, unknown> = {};
    // Object.entries on object returns [string, unknown][]
    // This works without type assertion because we've validated input is an object
    const entries = Object.entries(input);
    for (const [key, value] of entries) {
      result[key] = value;
    }
    return result;
  }

  /**
   * Thực hiện retry cho invoke Claude Messages API với exponential backoff.
   * Không dùng child_process — gọi trực tiếp qua Anthropic SDK for Node.
   */
  private static async withRetry<T>(
    invoke: () => Promise<T>,
    maxAttempts: number = 3,
    baseSeconds: number = 5,
  ): Promise<T> {
    let attempt = 1;
    let lastError = '';

    while (attempt <= maxAttempts) {
      try {
        return await invoke();
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);

        // Nếu chưa hết attempt, wait theo exponential backoff
        if (attempt < maxAttempts) {
          const backoff = Math.min(2 ** (attempt - 1) * baseSeconds, 30);
          await new Promise(r => setTimeout(r, backoff * 1000));
        }
        attempt += 1;
      }
    }

    throw new Error(
      `Lỗi: invoke Claude thất bại sau ${maxAttempts} lần thử. Lỗi cuối cùng: ${lastError}`,
    );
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

    // 6. Tool definitions cho roles có tool-use bật (dev/architect/po)
    const toolsEnabled = ['dev', 'architect', 'po'].includes(this.options.role);

    // 7. Thực thi invoke qua Anthropic Messages API với retry + tool loop
    const retryConfig = {
      maxAttempts: 3,
      baseSeconds: 5,
    };

    const executionResult = await ClaudeInvoker.withRetry<
      | { success: true; output: string; error: ''; durationMs: number }
      | { success: false; output: undefined; error: string; durationMs: number }
    >(
      async () => {
        // Build system prompt with tool descriptions if enabled
        let systemPrompt = ctxResult.context;
        if (toolsEnabled) {
          systemPrompt += '\n\n--- CÔNG CỤ KHẢ DỤNG ---\n';
          systemPrompt +=
            'Khi cần tạo nhánh, commit, push, hoặc mở PR, hãy dùng tool_use. Không tự thực thi git bằng câu lệnh bash. Tool có sẵn:\n';
          systemPrompt +=
            '- run_git_command: {args: ["subcommand", "arg1", ...]}\n';
          systemPrompt +=
            '- create_pull_request: {owner: string, repo: string, title: string, body: string, head: string, base: string, labels?: string[]}\n';
          systemPrompt +=
            '- write_file: {path: string (repo-relative), content: string} — ghi/sửa file artifacts (role PO; cấm protected paths .github/**, sdlc.config.yml)\n';
          systemPrompt +=
            'Chỉ dùng tool khi thực sự cần thao tác git/PR. Output text thường cho phần giải thích/reporting.';
        }

        let messages: MessageParam[] = [{ role: 'user', content: userMessage }];

        let finalOutput = '';
        let turnCount = 0;

        while (turnCount < maxTurns) {
          turnCount += 1;

          const response = await this.anthropic.messages.create({
            model: resolvedModel ?? 'claude-3-5-sonnet-20240620',
            max_tokens: DEFAULT_MAX_TOKENS,
            messages,
            system: systemPrompt,
            tools: toolsEnabled
              ? ([
                  {
                    name: 'run_git_command',
                    description:
                      'Chạy lệnh git an toàn (argv array, không shell). Subcommand: branch, checkout, add, commit, push, status, log, diff, rev-parse. Cấm flag --force/-f/--amend. Cấm push vào main/master/develop/release/*.',
                    input_schema: {
                      type: 'object',
                      properties: {
                        args: {
                          type: 'array',
                          items: { type: 'string' },
                          description:
                            'argv cho git, ví dụ ["checkout", "-b", "dev-1"]',
                        },
                      },
                      required: ['args'],
                    },
                  },
                  {
                    name: 'create_pull_request',
                    description:
                      'Tạo PR qua Octokit. Các field: owner, repo, title, body, head, base, labels? (mảng string).',
                    input_schema: {
                      type: 'object',
                      properties: {
                        owner: { type: 'string' },
                        repo: { type: 'string' },
                        title: { type: 'string' },
                        body: { type: 'string' },
                        head: { type: 'string' },
                        base: { type: 'string' },
                        labels: {
                          type: 'array',
                          items: { type: 'string' },
                        },
                      },
                      required: [
                        'owner',
                        'repo',
                        'title',
                        'body',
                        'head',
                        'base',
                      ],
                    },
                  },
                  {
                    name: 'write_file',
                    description:
                      'Ghi/sửa file artifacts (repo-relative path). Chỉ dùng cho role PO (docs .md/.puml, gỡ conflict). Cấm ghi .github/** và sdlc.config.yml; không tự thực thi git bằng tool này.',
                    input_schema: {
                      type: 'object',
                      properties: {
                        path: {
                          type: 'string',
                          description:
                            'Đường dẫn repo-relative, ví dụ "docs/issues/issue-42/po/05-decision-and-questions.md"',
                        },
                        content: {
                          type: 'string',
                          description:
                            'Nội dung đầy đủ của file (ghi đè toàn bộ).',
                        },
                      },
                      required: ['path', 'content'],
                    },
                  },
                ] satisfies Tool[])
              : undefined,
          });

          const textBlocks = response.content
            .filter(block => block.type === 'text')
            .map(block => block.text);
          if (textBlocks.length > 0) {
            finalOutput = textBlocks.join('\n');
          }

          const toolUseBlocks = response.content.filter(
            block => block.type === 'tool_use',
          );
          if (toolUseBlocks.length === 0) {
            // Không có tool use -> kết thúc
            return {
              success: true,
              output: finalOutput,
              error: '',
              durationMs: 0,
            };
          }

          // Có tool_use -> thực thi từng tool và append tool_result
          const toolResults: ToolResultBlockParam[] = [];
          for (const toolBlock of toolUseBlocks) {
            try {
              const octokit =
                this.options.role === 'dev'
                  ? new (await import('@octokit/rest')).Octokit({
                      auth: process.env.GITHUB_TOKEN,
                    })
                  : undefined;

              const toolInput = toolBlock.input;
              if (
                toolInput === null ||
                toolInput === undefined ||
                typeof toolInput !== 'object'
              ) {
                throw new Error(
                  `Tool input không hợp lệ: ${String(toolInput)}`,
                );
              }
              // Type guard for Record<string, unknown>
              const recordInput: Record<string, unknown> = {};
              const rawInput = ClaudeInvoker.toRecord(toolInput);
              for (const key of Object.keys(rawInput)) {
                if (typeof key === 'string') {
                  const value = rawInput[key];
                  recordInput[key] = value;
                }
              }
              if (
                Object.keys(recordInput).length !== Object.keys(rawInput).length
              ) {
                throw new Error('Tool input keys không hợp lệ.');
              }
              const result = await ToolRunner.runTool(
                toolBlock.name,
                recordInput,
                octokit,
                toolBlock.name === 'write_file'
                  ? this.options.allowedPaths
                  : undefined,
              );

              toolResults.push({
                tool_use_id: toolBlock.id,
                type: 'tool_result',
                content: result,
                is_error: false,
              });
            } catch (err: unknown) {
              const message = err instanceof Error ? err.message : String(err);
              toolResults.push({
                tool_use_id: toolBlock.id,
                type: 'tool_result',
                content: `Lỗi: ${message}`,
                is_error: true,
              });
            }
          }

          // Append assistant message (with tool_use) + user message (with tool_result)
          messages = [
            ...messages,
            {
              role: 'assistant',
              content: response.content,
            },
            {
              role: 'user',
              content: toolResults,
            },
          ];

          // Nếu stop_reason khác tool_use, dừng loop
          if (response.stop_reason !== 'tool_use') {
            break;
          }
        }

        return {
          success: true,
          output: finalOutput,
          error: '',
          durationMs: 0,
        };
      },
      retryConfig.maxAttempts,
      retryConfig.baseSeconds,
    );

    const durationMs = Date.now() - startMs;

    // 10. Xây dựng kết quả (plain object, sau đó validate qua schema)
    const successVal: boolean = executionResult.success === true;
    const outputVal: string | undefined =
      successVal && executionResult.output !== undefined
        ? executionResult.output
        : undefined;
    const errorVal: string | undefined =
      !successVal && executionResult.error !== undefined
        ? executionResult.error
        : undefined;
    const rawResult: ClaudeInvokerResultProps = {
      role: this.options.role,
      success: executionResult.success,
      output: outputVal,
      error: errorVal,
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
