import { CommandArgumentExtractor } from './CommandArgumentExtractor';
import { CommandParser } from './CommandParser';
import { CommandType } from './CommandType';
import { CommandValidator } from './CommandValidator';

export class CommandsSelfCheck {
  private static assert(condition: boolean, message: string): void {
    if (!condition) {
      throw new Error(`ASSERT FAILED: ${message}`);
    }
  }

  static main(): void {
    const parser = new CommandParser();
    const validator = new CommandValidator();
    const extractor = new CommandArgumentExtractor();

    // parseCommand
    const c1 = parser.parseCommand('xin chao\n/po\n');
    CommandsSelfCheck.assert(c1 !== null, 'parseCommand should find /po');
    if (c1 !== null) {
      CommandsSelfCheck.assert(
        c1.getType() === CommandType.PO,
        'parseCommand type should be PO',
      );
      CommandsSelfCheck.assert(
        c1.getRaw() === '/po',
        'parseCommand raw should be /po',
      );
    }

    const c2 = parser.parseCommand('  /ARCHITECT  \n');
    CommandsSelfCheck.assert(
      c2 !== null,
      'parseCommand should find /ARCHITECT (case-insensitive)',
    );
    if (c2 !== null) {
      CommandsSelfCheck.assert(
        c2.getType() === CommandType.ARCHITECT,
        'parseCommand type should be ARCHITECT',
      );
    }

    const c3 = parser.parseCommand('chỉ có văn bản thường\n');
    CommandsSelfCheck.assert(
      c3 === null,
      'parseCommand should return null when no command line',
    );

    const c4 = parser.parseCommand('/lệnh-không-hợp-le\n');
    CommandsSelfCheck.assert(
      c4 === null,
      'parseCommand should return null for invalid command',
    );

    // validate_command
    CommandsSelfCheck.assert(
      validator.validate('/po').valid === true,
      'validate /po should be valid',
    );
    CommandsSelfCheck.assert(
      validator.validate('/help').valid === true,
      'validate /help should be valid',
    );
    const invalid = validator.validate('/xxx');
    CommandsSelfCheck.assert(
      invalid.valid === false,
      'validate /xxx should be invalid',
    );
    CommandsSelfCheck.assert(
      typeof invalid.error === 'string' &&
        invalid.error.includes('Lệnh không hợp lệ: /xxx'),
      'invalid error should contain message',
    );

    // extractArgument
    const arg1 = extractor.extractArgument(
      '/po làm rõ\n/architect new ý tưởng\n',
      '/architect',
    );
    CommandsSelfCheck.assert(
      arg1 === 'new ý tưởng',
      `extractArgument architect new should be "new ý tưởng", got "${arg1}"`,
    );

    const arg4 = extractor.extractArgument('/po\n', '/po');
    CommandsSelfCheck.assert(
      arg4 === '',
      `extractArgument no-arg should be "", got "${arg4}"`,
    );

    const arg5 = extractor.extractArgument('không có lệnh\n', '/po');
    CommandsSelfCheck.assert(
      arg5 === '',
      `extractArgument missing should be "", got "${arg5}"`,
    );

    console.log('OK');
  }
}

CommandsSelfCheck.main();
