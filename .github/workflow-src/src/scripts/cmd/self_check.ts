import assert from 'node:assert';
import { ArgsExtractor } from './ArgsExtractor';
import { CommandParser } from './CommandParser';

// Self-check cho module cmd: CommandParser phân tích đúng, ArgsExtractor ghép args.
function checkCommandParser(): void {
  assert.strictEqual(
    new CommandParser({ body: '  /PO  something\nline2' }).parseCommand(),
    '/po  something',
  );
  assert.strictEqual(
    new CommandParser({ body: 'hello\nworld' }).parseCommand(),
    null,
  );
  assert.strictEqual(
    new CommandParser({ body: '\n\n  /Choose arg\n' }).parseCommand(),
    '/choose arg',
  );
  assert.strictEqual(new CommandParser({ body: '' }).parseCommand(), null);
}

function checkArgsExtractor(): void {
  const ext = new ArgsExtractor({ cmd: '/po', args: ['a', 'b c'] });
  assert.strictEqual(ext.chooseArgs(), 'a b c');
  assert.strictEqual(ext.combineArgs(), 'a b c');
  assert.strictEqual(
    new ArgsExtractor({ cmd: '/x', args: [] }).chooseArgs(),
    '',
  );
}

function main(): void {
  checkCommandParser();
  checkArgsExtractor();
  console.log('OK');
}

if (require.main === module) {
  main();
}
