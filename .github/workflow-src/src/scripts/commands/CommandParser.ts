import { Command } from './Command';
import type { CommandType } from './CommandType';
import { CommandValidator } from './CommandValidator';

export class CommandParser {
  private readonly validator = new CommandValidator();

  parseCommand(body: string): Command | null {
    const lines = body.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('/')) {
        const token = trimmed.split(/\s+/)[0].toLowerCase();
        const validation = this.validator.validate(token);
        if (!validation.valid) {
          return null;
        }
        return new Command({ type: token as CommandType, raw: trimmed });
      }
    }
    return null;
  }
}
