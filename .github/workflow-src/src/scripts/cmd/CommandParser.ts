import * as z from 'zod';

export interface CommandParserProps {
  body: string;
}

export const CommandParserSchema = z.object({
  body: z.string(),
});

// Phân tích lệnh từ nội dung: dòng đầu tiên (sau khi trim) bắt đầu bằng '/',
// trả về lệnh đã chuyển thành chữ thường; null nếu không tìm thấy.
export class CommandParser {
  private readonly body: string;

  constructor(props: CommandParserProps) {
    const parsed = CommandParserSchema.parse(props);
    this.body = parsed.body;
  }

  parseCommand(): string | null {
    const lines = this.body.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('/')) {
        return trimmed.toLowerCase();
      }
    }
    return null;
  }
}
