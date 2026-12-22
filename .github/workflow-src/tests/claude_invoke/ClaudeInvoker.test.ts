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

describe('ClaudeInvoker (gọi thật bị chặn bằng mockMessagesCreate)', () => {
  beforeEach(() => {
    vi.mocked(mockMessagesCreate).mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
    });
  });

  afterEach(() => {
    vi.mocked(mockMessagesCreate).mockReset();
    delete process.env.ANTHROPIC_DEFAULT_OPUS_MODEL;
    delete process.env.ANTHROPIC_DEFAULT_SONNET_MODEL;
    delete process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL;
    delete process.env.ANTHROPIC_MODEL;
  });

  it('trả về output từ mock khi invoke thành công', async () => {
    const invoker = buildInvoker('dev', 'xin chao');
    const result = await invoker.invoke();

    expect(mockMessagesCreate).toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.output).toBe('ok');
    expect(result.role).toBe('dev');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('truyền user input và system context vào messages.create qua mock', async () => {
    const invoker = buildInvoker('reviewer', 'review code');
    await invoker.invoke();

    const call = vi.mocked(mockMessagesCreate).mock.calls[0][0];
    expect(call.messages[0].role).toBe('user');
    expect(call.messages[0].content).toContain('review code');
    expect(typeof call.system).toBe('string');
  });

  it('đọc config qua ConfigReader (mock)', async () => {
    const invoker = buildInvoker('dev', 'x');
    await invoker.invoke();

    expect(vi.mocked(configMock.getDefaultModel)).toHaveBeenCalled();
    expect(vi.mocked(configMock.getMaxTurns)).toHaveBeenCalled();
    expect(vi.mocked(configMock.getSkills)).toHaveBeenCalledWith('dev');
    expect(vi.mocked(configMock.getPlugins)).toHaveBeenCalledWith('dev');
  });
});
