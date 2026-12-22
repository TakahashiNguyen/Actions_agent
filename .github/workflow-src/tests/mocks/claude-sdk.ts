import { vi } from 'vitest';

/** Mock centralized cho @anthropic-ai/sdk. Tất cả test import file này
 *  để Anthropic.messages.create bị chặn, không gọi thật. */
export const mockMessagesCreate = vi.fn();

class MockAnthropic {
  messages = { create: mockMessagesCreate };
}

export const mockAnthropic = new MockAnthropic();

vi.mock('@anthropic-ai/sdk', () => ({
  Anthropic: MockAnthropic,
}));
