import { z } from 'zod';
import { CommandType } from './CommandType';

export interface CommandProps {
  type: CommandType;
  raw: string;
  argument?: string;
}

export const CommandSchema = z.object({
  type: z.nativeEnum(CommandType),
  raw: z.string().min(1),
  argument: z.string().optional(),
});

export class Command {
  private readonly type: CommandType;
  private readonly raw: string;
  private readonly argument?: string;

  constructor(props: CommandProps) {
    const parsed = CommandSchema.parse(props);
    this.type = parsed.type;
    this.raw = parsed.raw;
    this.argument = parsed.argument;
  }

  getType(): CommandType {
    return this.type;
  }
  getRaw(): string {
    return this.raw;
  }
  getArgument(): string | undefined {
    return this.argument;
  }

  toJSON(): unknown {
    return CommandSchema.parse({
      type: this.type,
      raw: this.raw,
      argument: this.argument,
    });
  }
}
