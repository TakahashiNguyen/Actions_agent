import { Octokit } from '@octokit/rest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToolRunner } from '../../src/scripts/claude_invoke/ToolRunner';

const mocks = vi.hoisted(() => ({
  pullsCreate: vi.fn(),
  execFile: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.execFile,
}));

vi.mock('@octokit/rest', () => {
  class MockOctokit {
    rest = { pulls: { create: mocks.pullsCreate } };
  }
  return { Octokit: MockOctokit };
});

function gitOk(stdout: string) {
  mocks.execFile.mockImplementation(
    (
      _cmd: string,
      _args: string[],
      _opts: unknown,
      cb: (...a: unknown[]) => void,
    ) => cb(null, stdout, ''),
  );
}

function gitFail(message: string, stderr: string) {
  mocks.execFile.mockImplementation(
    (
      _cmd: string,
      _args: string[],
      _opts: unknown,
      cb: (...a: unknown[]) => void,
    ) => cb(new Error(message), '', stderr),
  );
}

afterEach(() => {
  vi.mocked(mocks.execFile).mockReset();
  vi.mocked(mocks.pullsCreate).mockReset();
});

describe('ToolRunner.runTool — validate & error paths', () => {
  it('trả lỗi khi tool không xác định', async () => {
    const out = await ToolRunner.runTool('nope', ['x']);
    expect(out).toMatch(/Lỗi: tool không xác định/);
  });

  it('run_git_command: thiếu subcommand -> trả lỗi', async () => {
    const out = await ToolRunner.runTool('run_git_command', []);
    expect(out).toMatch(/run_git_command cần args là mảng string/);
    expect(mocks.execFile).not.toHaveBeenCalled();
  });

  it('run_git_command: flag nguy hiểm bị chặn, không chạy git', async () => {
    const out1 = await ToolRunner.runTool('run_git_command', {
      args: ['push', '--force', 'origin'],
    });
    expect(out1).toMatch(/Cấm flag nguy hiểm/);
    const out2 = await ToolRunner.runTool('run_git_command', {
      args: ['commit', '--amend'],
    });
    expect(out2).toMatch(/Cấm flag nguy hiểm/);
    expect(mocks.execFile).not.toHaveBeenCalled();
  });

  it('run_git_command: git lỗi -> trả lỗi kèm stderr', async () => {
    gitFail('boom', 'fatal: not a git repository');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['status'],
    });
    expect(out).toMatch(/Lệnh git thất bại/);
  });

  it('run_git_command: thành công, argv được mask credential', async () => {
    gitOk('abc1234');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['commit', '-m', 'https://user:secret@host'],
    });
    expect(out).toBe('abc1234');
    const [cmd, argv] = mocks.execFile.mock.calls[0];
    expect(cmd).toBe('git');
    expect(argv).toEqual(['commit', '-m', 'https://<masked>@host']);
  });
});

describe('ToolRunner.runTool — create_pull_request', () => {
  it('thiếu octokit -> trả lỗi', async () => {
    const out = await ToolRunner.runTool('create_pull_request', {
      owner: 'o',
      repo: 'r',
      title: 't',
      body: 'b',
      head: 'h',
      base: 'base',
    });
    expect(out).toMatch(/Thiếu Octokit/);
  });

  it('thiếu đủ args -> trả lỗi', async () => {
    const octokit = new Octokit();
    const out = await ToolRunner.runTool(
      'create_pull_request',
      { owner: 'o', repo: 'r', title: 't' },
      octokit,
    );
    expect(out).toMatch(/thiếu tham số string/);
  });

  it('trả PR number, mask Bearer token trong title/body', async () => {
    mocks.pullsCreate.mockResolvedValue({ data: { number: 42 } });
    const octokit = new Octokit();
    const out = await ToolRunner.runTool(
      'create_pull_request',
      {
        owner: 'owner',
        repo: 'repo',
        title: 'Bearer abc',
        body: 'body Bearer xyz',
        head: 'head-b',
        base: 'main',
        labels: ['x'],
      },
      octokit,
    );
    expect(out).toBe('Đã tạo PR #42: Bearer <masked> (head-b → main)');
    expect(mocks.pullsCreate).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      title: 'Bearer <masked>',
      body: 'body Bearer <masked>',
      head: 'head-b',
      base: 'main',
      labels: ['x'],
    });
  });
});

describe('ToolRunner — branch protection & push rules', () => {
  it('checkPushSpec: refspec hợp lệ trả về null', async () => {
    // Need to test through run_git_command since checkPushSpec is private
    gitOk('pushed');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', 'feature/test:refs/heads/feature/test'],
    });
    expect(out).toBe('pushed');
    expect(mocks.execFile).toHaveBeenCalled();
  });

  it('push remote khác origin bị chặn', async () => {
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'upstream', 'feature/test'],
    });
    expect(out).toMatch(/Cấm push remote/);
  });

  it('push vào branch protected (main) bị chặn', async () => {
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', 'main:main'],
    });
    expect(out).toMatch(/Cấm push vào branch protected/);
  });

  it('push vào branch release/* bị chặn', async () => {
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', 'release/v1.0:release/v1.0'],
    });
    expect(out).toMatch(/Cấm push vào branch protected/);
  });

  it('force push refspec bị chặn', async () => {
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', '+feature/test:feature/test'],
    });
    expect(out).toMatch(/Cấm force push/);
  });

  it('git command error path (catch block)', async () => {
    // Simulate git error
    gitFail('boom', 'fatal: not a git repository');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['status'],
    });
    expect(out).toMatch(/Lệnh git thất bại/);
  });
});

describe('ToolRunner — sanitizeArgv branches', () => {
  it('sanitizeArgv: args không có :// giữ nguyên', async () => {
    gitOk('ok');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['commit', '-m', 'plain message'],
    });
    expect(out).toBe('ok');
    const argv = mocks.execFile.mock.calls[0][1];
    expect(argv).toEqual(['commit', '-m', 'plain message']);
  });

  it('sanitizeArgv: url có :// nhưng không có @', async () => {
    gitOk('ok');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['commit', '-m', 'https://example.com/path'],
    });
    expect(out).toBe('ok');
    const argv = mocks.execFile.mock.calls[0][1];
    expect(argv).toContain('https://<masked>');
  });

  it('sanitizeArgv: url có user:pass@host được mask', async () => {
    gitOk('ok');
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', 'https://user:secret@host/repo.git'],
    });
    expect(out).toBe('ok');
    const argv = mocks.execFile.mock.calls[0][1];
    expect(argv).toContain('https://<masked>@host/repo.git');
  });

  it('checkPushSpec: refspec rỗng trả lỗi', async () => {
    const out = await ToolRunner.runTool('run_git_command', {
      args: ['push', 'origin', ':'],
    });
    expect(out).toMatch(/refspec push không hợp lệ/);
  });
});
