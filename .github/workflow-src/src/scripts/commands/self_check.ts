import { CommandArgumentExtractor } from './CommandArgumentExtractor';
import { CommandParser } from './CommandParser';
import { CommandType } from './CommandType';
import { CommandValidator } from './CommandValidator';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERT FAILED: ${message}`);
  }
}

const parser = new CommandParser();
const validator = new CommandValidator();
const extractor = new CommandArgumentExtractor();

// parseCommand
const c1 = parser.parseCommand('xin chao\n/po\n');
assert(c1 !== null, 'parseCommand should find /po');
if (c1 !== null) {
  assert(c1.getType() === CommandType.PO, 'parseCommand type should be PO');
  assert(c1.getRaw() === '/po', 'parseCommand raw should be /po');
}

const c2 = parser.parseCommand('  /ARCHITECT  \n');
assert(c2 !== null, 'parseCommand should find /ARCHITECT (case-insensitive)');
if (c2 !== null) {
  assert(
    c2.getType() === CommandType.ARCHITECT,
    'parseCommand type should be ARCHITECT',
  );
}

const c3 = parser.parseCommand('chỉ có văn bản thường\n');
assert(c3 === null, 'parseCommand should return null when no command line');

const c4 = parser.parseCommand('/lệnh-không-hợp-le\n');
assert(c4 === null, 'parseCommand should return null for invalid command');

// validate_command
assert(
  validator.validate('/po').valid === true,
  'validate /po should be valid',
);
assert(
  validator.validate('/help').valid === true,
  'validate /help should be valid',
);
const invalid = validator.validate('/xxx');
assert(invalid.valid === false, 'validate /xxx should be invalid');
assert(
  typeof invalid.error === 'string' &&
    invalid.error.includes('Lệnh không hợp lệ: /xxx'),
  'invalid error should contain message',
);

// extractArgument
const arg1 = extractor.extractArgument('/choose 2\n/po\n', '/choose');
assert(arg1 === '2', `extractArgument choose should be "2", got "${arg1}"`);

const arg2 = extractor.extractArgument('/combine 1+3\n', '/combine');
assert(
  arg2 === '1+3',
  `extractArgument combine should be "1+3", got "${arg2}"`,
);

const arg3 = extractor.extractArgument('/new ý tưởng mới\n', '/new');
assert(
  arg3 === 'ý tưởng mới',
  `extractArgument new should be "ý tưởng mới", got "${arg3}"`,
);

const arg4 = extractor.extractArgument('/po\n', '/po');
assert(arg4 === '', `extractArgument no-arg should be "", got "${arg4}"`);

const arg5 = extractor.extractArgument('không có lệnh\n', '/po');
assert(arg5 === '', `extractArgument missing should be "", got "${arg5}"`);

console.log('OK');
