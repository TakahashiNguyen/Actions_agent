import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CliCommands,
  initialPhaseState,
  readFlag,
  requireFlag,
  requireIntFlag,
} from '../../src/cli/CliCommands';
import { StateManager } from '../../src/scripts/state';

const fsMocks = vi.hoisted(() => ({
  appendFileSync: vi.fn(),
  writeFileSync: vi.fn(),
}));

vi.mock('fs', () => {
  const { appendFileSync, writeFileSync } = fsMocks;
  return {
    appendFileSync,
    writeFileSync,
    promises: {
      rm: vi.fn(),
      mkdir: vi.fn(),
      cp: vi.fn(),
    },
  };
});

const mocks = vi.hoisted(() => ({
  createComment: vi.fn(),
  listComments: vi.fn(),
  listLabelsOnIssue: vi.fn(),
  addLabels: vi.fn(),
  issuesGet: vi.fn(),
  pullsGet: vi.fn(),
  setupRun: vi.fn(),
  setupIsSuccess: vi.fn(() => true),
  setupGetErrors: vi.fn(() => []),
  setupGetWarnings: vi.fn(() => []),
  invokerInvoke: vi.fn(),
}));

vi.mock('@octokit/rest', () => {
  const {
    createComment,
    listComments,
    listLabelsOnIssue,
    addLabels,
    issuesGet,
    pullsGet,
  } = mocks;
  class Octokit {
    rest = {
      issues: {
        createComment,
        listComments,
        listLabelsOnIssue,
        addLabels,
        get: issuesGet,
      },
      pulls: { get: pullsGet },
    };
  }
  return { Octokit };
});

vi.mock('../../src/scripts/claude_setup', () => {
  const { setupRun, setupIsSuccess, setupGetErrors, setupGetWarnings } = mocks;
  class ClaudeSetupOrchestrator {
    async run() {
      await setupRun();
      return {
        isSuccess: setupIsSuccess,
        getErrors: setupGetErrors,
        getWarnings: setupGetWarnings,
      };
    }
  }
  return { ClaudeSetupOrchestrator };
});
vi.mock('../../src/scripts/claude_invoke', () => {
  const { invokerInvoke } = mocks;
  class ClaudeInvoker {
    async invoke() {
      return invokerInvoke();
    }
  }
  return { ClaudeInvoker };
});

const origEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  fsMocks.appendFileSync.mockClear();
  fsMocks.writeFileSync.mockClear();
  process.env = { ...origEnv };
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_TOKEN = 'test-token';
  process.env.GITHUB_OUTPUT = '/tmp/gh-output';
});

afterEach(() => {
  process.env = origEnv;
  vi.restoreAllMocks();
});

describe('flag helpers', () => {
  it('readFlag: có flag thì trả giá trị sau flag', () => {
    expect(readFlag(['node', 'cli', '--issue', '42'], '--issue')).toBe('42');
    expect(readFlag(['node', 'cli', '--nope', 'x'], '--issue')).toBeUndefined();
  });

  it('requireFlag: thiếu flag ném lỗi', () => {
    expect(requireFlag(['node', 'cli', '--issue', '42'], '--issue')).toBe('42');
    expect(() => requireFlag(['node', 'cli'], '--issue')).toThrow(
      'Lỗi: thiếu tham số --issue',
    );
  });

  it('requireIntFlag: giá trị không phải int dương ném lỗi', () => {
    expect(requireIntFlag(['node', 'cli', '--issue', '42'], '--issue')).toBe(
      42,
    );
    expect(() =>
      requireIntFlag(['node', 'cli', '--issue', '0'], '--issue'),
    ).toThrow();
    expect(() =>
      requireIntFlag(['node', 'cli', '--issue', 'abc'], '--issue'),
    ).toThrow();
    expect(() =>
      requireIntFlag(['node', 'cli', '--issue', '-3'], '--issue'),
    ).toThrow();
  });
});

describe('initialPhaseState', () => {
  it('trả về state shape chuẩn', () => {
    const state = initialPhaseState(7, 'intake', 'bot');
    expect(state.version).toBe(1);
    expect(state.issue).toBe(7);
    expect(state.phase).toBe('intake');
    expect(state.auto_step).toBe(1);
    expect(state.solutions).toEqual([]);
    expect(state.selected).toBeNull();
    expect(state.combined_pr).toBeNull();
    expect(state.remediation).toEqual({});
    expect(state.updated_by).toBe('bot');
    expect(typeof state.updated_at).toBe('string');
  });
});

describe('CliCommands pure methods', () => {
  let cmd: CliCommands;

  beforeEach(() => {
    cmd = new CliCommands();
  });

  it('splitRepository: hợp lệ', () => {
    expect(cmd.splitRepository('owner/repo')).toEqual(['owner', 'repo']);
  });

  it('splitRepository: sai định dạng ném lỗi', () => {
    expect(() => cmd.splitRepository('')).toThrow(
      'GITHUB_REPOSITORY chưa được thiết lập',
    );
    expect(() => cmd.splitRepository('a/b/c')).toThrow(
      'repository không hợp lệ: a/b/c',
    );
    expect(() => cmd.splitRepository('owner')).toThrow(
      'repository không hợp lệ: owner',
    );
  });

  it('requireIssue: flag --issue ưu tiên env', () => {
    process.env.SDLC_ISSUE_NUMBER = '9';
    expect(cmd.requireIssue(['node', 'cli', '--issue', '42'])).toBe(42);
    expect(cmd.requireIssue(['node', 'cli'])).toBe(9);
  });

  it('requireIssue: thiếu cả hai ném lỗi', () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    expect(() => cmd.requireIssue(['node', 'cli'])).toThrow(
      'thiếu --issue hoặc env SDLC_ISSUE_NUMBER',
    );
    process.env.SDLC_ISSUE_NUMBER = 'abc';
    expect(() => cmd.requireIssue(['node', 'cli'])).toThrow();
  });

  it('createCommentOnIssue gọi Octokit issues.createComment', async () => {
    mocks.createComment.mockResolvedValue({ data: { id: 1 } });
    await cmd.createCommentOnIssue('42', 'body');
    expect(mocks.createComment).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 42,
      body: 'body',
    });
  });

  it('invokeRole thành công trả output', async () => {
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.invokerInvoke.mockResolvedValue({ success: true, output: 'ok' });
    const out = await cmd.invokeRole('po', 'x');
    expect(out).toBe('ok');
  });

  it('invokeRole setup thất bại ném lỗi', async () => {
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.setupIsSuccess.mockReturnValue(false);
    mocks.setupGetErrors.mockReturnValue(['e1']);
    mocks.setupGetWarnings.mockReturnValue(['w1']);
    await expect(cmd.invokeRole('po', 'x')).rejects.toThrow(
      'setup role po thất bại',
    );
  });

  it('invokeRole invoker thất bại ném lỗi', async () => {
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.invokerInvoke.mockResolvedValue({ success: false, error: 'boom' });
    await expect(cmd.invokeRole('po', 'x')).rejects.toThrow('role po thất bại');
  });

  it('latestUserCommand: không có comment user → type rỗng', async () => {
    mocks.listComments.mockResolvedValue({ data: [] });
    const res = await cmd.latestUserCommand(1);
    expect(res.type).toBe('');
    expect(res.command).toBe('');
    expect(res.body).toBe('');
  });

  it('latestUserCommand: có comment user bot bị bỏ qua', async () => {
    mocks.listComments.mockResolvedValue({
      data: [
        { user: { type: 'Bot' }, body: '/po x' },
        { user: { type: 'User' }, body: '/dev y' },
      ],
    });
    const res = await cmd.latestUserCommand(1);
    expect(res.command).toBe('/dev y');
    expect(res.body).toBe('/dev y');
  });

  it('parse: isBot → emitParse is_bot=true, không gọi API', async () => {
    process.env.COMMENT_USER_TYPE = 'Bot';
    const spy = vi.spyOn(cmd, 'emitParse');
    await cmd.parse();
    expect(spy).toHaveBeenCalledWith({
      isBot: true,
      issueNumber: '',
      command: '',
    });
    expect(mocks.listComments).not.toHaveBeenCalled();
  });

  it('parse: không có token slash → emitParse command rỗng', async () => {
    process.env.EVENT_NAME = 'issue_comment';
    process.env.COMMENT_BODY = 'xin chào';
    process.env.COMMENT_USER = 'alice';
    const spy = vi.spyOn(cmd, 'emitParse');
    await cmd.parse();
    expect(spy).toHaveBeenCalledWith({
      isBot: false,
      issueNumber: '',
      command: '',
    });
  });

  it('emitParse: GITHUB_OUTPUT định nghĩa → appendFileSync', () => {
    const append = fsMocks.appendFileSync;
    cmd.emitParse({ isBot: false, issueNumber: '3', command: '/po' });
    expect(append).toHaveBeenCalledWith(
      '/tmp/gh-output',
      'is_bot=false\nissue_number=3\ncommand=/po\n',
    );
  });

  it('emitParse: không có GITHUB_OUTPUT → console.log JSON', () => {
    delete process.env.GITHUB_OUTPUT;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    cmd.emitParse({ isBot: true, issueNumber: '', command: '' });
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ is_bot: true, issue_number: '', command: '' }),
    );
  });

  it('labels: in từng label', async () => {
    mocks.listLabelsOnIssue.mockResolvedValue({
      data: [{ name: 'a' }, { name: 'b' }],
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await cmd.labels(['node', 'cli', '--pr', '5']);
    expect(mocks.listLabelsOnIssue).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 5,
      per_page: 100,
    });
    expect(log).toHaveBeenCalledWith('a');
    expect(log).toHaveBeenCalledWith('b');
  });

  it('addLabel: gọi addLabels', async () => {
    mocks.addLabels.mockResolvedValue({});
    await cmd.addLabel(['node', 'cli', '--pr', '5', '--label', 'x']);
    expect(mocks.addLabels).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 5,
      labels: ['x'],
    });
  });

  it('aggregate: success → AWAITING_SELECTION, failure → INTAKE, ghi file out', () => {
    const writeFile = fsMocks.writeFileSync;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    cmd.aggregate([
      'node',
      'cli',
      '--issue',
      '1',
      '--result',
      'success',
      '--out',
      '/tmp/out.json',
    ]);
    expect(writeFile).toHaveBeenCalledWith(
      '/tmp/out.json',
      expect.stringContaining('"phase": "awaiting-selection"'),
    );
    cmd.aggregate([
      'node',
      'cli',
      '--issue',
      '1',
      '--result',
      'failure',
      '--out',
      '/tmp/out2.json',
    ]);
    expect(writeFile).toHaveBeenCalledWith(
      '/tmp/out2.json',
      expect.stringContaining('"phase": "intake"'),
    );
  });

  it('runRole: thành công in output', async () => {
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.invokerInvoke.mockResolvedValue({
      success: true,
      output: 'role output',
    });
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    await cmd.runRole(['node', 'cli', '--role', 'po', '--input', 'x']);
    expect(write).toHaveBeenCalledWith('role output\n');
    expect(process.exitCode).toBeUndefined();
  });

  it('runRole: thất bại → in error ra stderr và exitCode=1', async () => {
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.invokerInvoke.mockResolvedValue({ success: false, error: 'boom' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await cmd.runRole(['node', 'cli', '--role', 'po', '--input', 'x']);
    expect(error).toHaveBeenCalledWith('::error::Lỗi: role po thất bại: boom');
    expect(process.exitCode).toBe(1);
  });

  it('po: đăng phản hồi + state, in notice', async () => {
    mocks.issuesGet.mockResolvedValue({ data: { title: 't', body: 'b' } });
    mocks.setupRun.mockResolvedValue(undefined);
    mocks.invokerInvoke.mockResolvedValue({
      success: true,
      output: 'po output',
    });
    const postWithState = vi
      .spyOn(StateManager.prototype, 'postWithState')
      .mockResolvedValue(undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    await cmd.po(['node', 'cli', '--issue', '3']);
    expect(postWithState).toHaveBeenCalledTimes(1);
    expect(mocks.issuesGet).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 3,
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('::notice::'));
    expect(write).toHaveBeenCalledWith('po output\n');
  });

  it('postHelp: tạo comment help', async () => {
    mocks.createComment.mockResolvedValue({});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await cmd.postHelp(['node', 'cli', '--issue', '3']);
    expect(mocks.createComment).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 3,
      body: expect.stringContaining('/po'),
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('Đã đăng bảng lệnh'),
    );
  });

  it('commandArg: in argument trimmed', () => {
    process.env.COMMENT_BODY = '/po làm rõ yêu cầu';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    cmd.commandArg(['node', 'cli', '--cmd', '/po']);
    expect(log).toHaveBeenCalledWith('làm rõ yêu cầu');
  });

  it('prHeadRepo / prHeadRef: pulls.get trả dữ liệu', async () => {
    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature-x' } },
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await cmd.prHeadRepo(['node', 'cli', '--pr', '7']);
    expect(log).toHaveBeenCalledWith('owner/repo');
    await cmd.prHeadRef(['node', 'cli', '--pr', '7']);
    expect(log).toHaveBeenCalledWith('feature-x');
  });

  it('prHeadRef: pulls.get lỗi → trả chuỗi rỗng', async () => {
    mocks.pullsGet.mockRejectedValue(new Error('not found'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await cmd.prHeadRef(['node', 'cli', '--pr', '7']);
    expect(log).toHaveBeenCalledWith('');
  });
});
