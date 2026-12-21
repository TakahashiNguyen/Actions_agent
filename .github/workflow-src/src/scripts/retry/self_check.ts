import assert from 'node:assert';
import { CommandParser } from '../cmd/CommandParser';
import { BackoffScheduler } from './BackoffScheduler';

// Self-check cho module retry: BackoffScheduler tính toán đúng công thức
// base * 2^(attempt-2), tối đa 30s, jitter 0..2s.
function checkBackoffScheduler(): void {
  const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });

  // attempt=1 không xảy luồng thực (sleep chỉ gọi sau attempt++, nên lần đầu
  // là attempt=2). exponent=-1 => backoff=0, jitter 0..2 => total trong [0,2].
  const t1 = scheduler.compute(1, 1);
  assert.ok(
    t1 >= 0 && t1 <= 2,
    `attempt=1 (base=1) phải trong [0,2], nhận ${t1}`,
  );

  // attempt=2 => backoff = base = 1, jitter 0..2 => total trong [1,3]
  const t2 = scheduler.compute(1, 2);
  assert.ok(
    t2 >= 1 && t2 <= 3,
    `attempt=2 (base=1) phải trong [1,3], nhận ${t2}`,
  );

  // attempt=3 => backoff = 2, jitter 0..2 => [2,4]
  const t3 = scheduler.compute(1, 3);
  assert.ok(
    t3 >= 2 && t3 <= 4,
    `attempt=3 (base=1) phải trong [2,4], nhận ${t3}`,
  );

  // attempt=5 => backoff = 8, jitter 0..2 => [8,10]
  const t5 = scheduler.compute(1, 5);
  assert.ok(
    t5 >= 8 && t5 <= 10,
    `attempt=5 (base=1) phải trong [8,10], nhận ${t5}`,
  );

  // Giới hạn tối đa 30s: base lớn, attempt lớn => về 30 (backoff+ jitter cắt)
  const tBig = scheduler.compute(100, 10);
  assert.strictEqual(tBig, 30, `attempt lớn phải về tối đa 30, nhận ${tBig}`);

  // baseSeconds không âm
  assert.throws(() => scheduler.compute(-1, 2));
  // attempt phải là số nguyên
  assert.throws(() => scheduler.compute(1, 1.5));
}

// Self-check cho module cmd: CommandParser phân tích đúng.
function checkCommandParser(): void {
  // Dòng đầu bắt đầu bằng '/' => trả về toàn dòng đã trim, chữ thường
  // (giống bash: sed trim + tr lowercase, giữ khoảng trắng giữa các token)
  assert.strictEqual(
    new CommandParser({ body: '  /PO  something\nline2' }).parseCommand(),
    '/po  something',
  );
  // Không có dòng '/' => null
  assert.strictEqual(
    new CommandParser({ body: 'hello\nworld' }).parseCommand(),
    null,
  );
  // Dòng trống trước khi đến lệnh '/'
  assert.strictEqual(
    new CommandParser({ body: '\n\n  /Choose arg\n' }).parseCommand(),
    '/choose arg',
  );
  // body rỗng
  assert.strictEqual(new CommandParser({ body: '' }).parseCommand(), null);
}

function main(): void {
  checkBackoffScheduler();
  checkCommandParser();
  console.log('OK');
}

if (require.main === module) {
  main();
}
