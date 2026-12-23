import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaudeInvoker } from '../../src/scripts/claude_invoke/ClaudeInvoker';
import { mockMessagesCreate } from '../../tests/mocks/claude-sdk';

vi.mock('../../src/scripts/claude_invoke/AuthHeaderBuilder', () => ({
  AuthHeaderBuilder: { build: () => ({ source: 'test', authHeader: null }) },
}));

const { configMock } = vi.hoisted(() => ({
  configMock: {
    getDefaultModel: vi.fn(() => 'auto'),
    getModelOverride: vi.fn(() => null),
    getMaxTurns: vi.fn(() => 40),
    getTimeoutMinutes: vi.fn(() => 30),
    getSkills: vi.fn(() => []),
    getPlugins: vi.fn(() => []),
  },
}));

vi.mock('../../src/scripts/claude_invoke/ConfigReader', () => ({
  ConfigReader: configMock,
}));

const { ClaudeInvoker } = await vi.importActual<ClaudeInvoker>(
  '../../src/scripts/claude_invoke/ClaudeInvoker',
);

const buildInvoker = (role = 'dev', userInput = 'hello') =>
  new ClaudeInvoker({ role, userInput });

describe('ClaudeInvoker tool-use loop (mock anthropic.messages.create)', () => {
  beforeEach(() => {
    vi.mocked(mockMessagesCreate).mockReset();
    vi.mocked(mockMessagesCreate).mockResolvedValue({
      content: [{ type: 'text' as const, text: 'ok' }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(mockMessagesCreate).mockReset();
    delete process.env.ANTHROPIC_DEFAULT_OPUS_MODEL;
    delete process.env.ANTHROPIC_DEFAULT_SONNET_MODEL;
    delete process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL;
    delete process.env.ANTHROPIC_MODEL;
  });

  it('lọc text block, bỏ qua tool_use block và trả về output text', async () => {
    vi.mocked(mockMessagesCreate).mockResolvedValue({
      content: [
        {
          type: 'tool_use' as const,
          id: 'call_1',
          name: 'my_tool',
          input: { arg: 'val' },
        },
        { type: 'text' as const, text: 'ok done' },
      ],
    });

    const invoker = buildInvoker('dev', 'xin chao');
    const result = await invoker.invoke();

    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
    expect(result.output).toBe('ok done');
    expect(result.role).toBe('dev');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('thành công khi chỉ có text block (không có tool_use)', async () => {
    vi.mocked(mockMessagesCreate).mockResolvedValue({
      content: [{ type: 'text' as const, text: 'just text' }],
    });

    const invoker = buildInvoker('reviewer', 'review code');
    const result = await invoker.invoke();

    expect(result.success).toBe(true);
    expect(result.output).toBe('just text');
    expect(result.role).toBe('reviewer');
  });

  it('ghép nhiều text block bằng newline', async () => {
    vi.mocked(mockMessagesCreate).mockResolvedValue({
      content: [
        { type: 'text' as const, text: 'part 1' },
        { type: 'text' as const, text: 'part 2' },
      ],
    });

    const invoker = buildInvoker('dev', 'x');
    const result = await invoker.invoke();

    expect(result.output).toBe('part 1\npart 2');
  });

  it('retry: lần 1 lỗi, lần 2 thành công (backoff 5s, real-time)', async () => {
    vi.mocked(mockMessagesCreate)
      .mockRejectedValueOnce(new Error('API error'))
      .mockResolvedValueOnce({
        content: [{ type: 'text' as const, text: 'ok after retry' }],
      });

    const invoker = buildInvoker('dev', 'test');
    const result = await invoker.invoke();

    // Lỗi transient: retry lần 2, thành công
    expect(mockMessagesCreate).toHaveBeenCalledTimes(2);
    expect(result.success).toBe(true);
    expect(result.output).toBe('ok after retry');
    expect(result.role).toBe('dev');
  }, 15_000);

  it('truyền user input và system context vào messages.create', async () => {
    const invoker = buildInvoker('reviewer', 'review code');
    await invoker.invoke();

    const call = vi.mocked(mockMessagesCreate).mock.calls[0][0];
    expect(call.messages[0].role).toBe('user');
    expect(call.messages[0].content).toContain('review code');
    expect(typeof call.system).toBe('string');
  });
});
