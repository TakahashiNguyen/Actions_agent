import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobCommands, isProtected } from '../../src/cli/JobCommands';
import type * as stateModule from '../../src/scripts/state';

const fsMocks = vi.hoisted(() => ({
  appendFileSync: vi.fn(),
  readdirSync: vi.fn(() => []),
  promises: {
    rm: vi.fn().mockResolvedValue(undefined),
    mkdir: vi.fn().mockResolvedValue(undefined),
    cp: vi.fn().mockResolvedValue(undefined),
    readdir: vi.fn().mockResolvedValue([]),
    readlink: vi.fn().mockResolvedValue(''),
    stat: vi.fn().mockResolvedValue({ isDirectory: () => false }),
  },
}));

vi.mock('fs', () => {
  const { appendFileSync, readdirSync, promises } = fsMocks;
  return { appendFileSync, readdirSync, promises };
});

const mocks = vi.hoisted(() => ({
  createComment: vi.fn(),
  listComments: vi.fn(),
  listLabelsOnIssue: vi.fn(),
  addLabels: vi.fn(),
  issuesGet: vi.fn(),
  pullsGet: vi.fn(),
  pullsListFiles: vi.fn(),
  setupRun: vi.fn(),
  setupIsSuccess: vi.fn(() => true),
  setupGetErrors: vi.fn(() => []),
  setupGetWarnings: vi.fn(() => []),
  invokerInvoke: vi.fn(),
  stateLoad: vi.fn(),
  stateSave: vi.fn(),
  postWithState: vi.fn(),
  gitAddConfig: vi.fn().mockResolvedValue(undefined),
  gitRaw: vi.fn().mockResolvedValue(''),
  gitRevparse: vi.fn().mockRejectedValue(new Error('no merge head')),
  gitFetch: vi.fn().mockResolvedValue(undefined),
  gitCheckout: vi.fn().mockResolvedValue(undefined),
  gitPush: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@octokit/rest', () => {
  const {
    createComment,
    listComments,
    listLabelsOnIssue,
    addLabels,
    issuesGet,
    pullsGet,
    pullsListFiles,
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
      pulls: { get: pullsGet, listFiles: pullsListFiles },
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
  const { invokerInvoke, invokerCtor } = mocks;
  class ClaudeInvoker {
    constructor(opts: { role: string; userInput: string }) {
      invokerCtor?.(opts);
    }
    async invoke() {
      return invokerInvoke();
    }
  }
  class ConfigReader {
    static getMergeBaseBranch(): string | undefined {
      return process.env.MERGE_BASE_BRANCH;
    }
  }
  return { ClaudeInvoker, ConfigReader };
});

vi.mock('../../src/scripts/state', async importOriginal => {
  const actual = await importOriginal<typeof stateModule>();
  const { stateLoad, stateSave, postWithState } = mocks;
  class StateManager {
    stateLoad = stateLoad;
    stateSave = stateSave;
    postWithState = postWithState;
  }
  return {
    ...actual,
    StateManager,
  };
});

vi.mock('simple-git', () => {
  const { gitAddConfig, gitRaw, gitRevparse, gitFetch, gitCheckout, gitPush } =
    mocks;
  return {
    simpleGit: vi.fn(() => ({
      addConfig: gitAddConfig,
      raw: gitRaw,
      revparse: gitRevparse,
      merge: vi.fn().mockResolvedValue(undefined),
      fetch: gitFetch,
      checkout: gitCheckout,
      push: gitPush,
    })),
  };
});

const origEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  process.env = { ...origEnv };
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_TOKEN = 'test-token';
  process.env.GITHUB_OUTPUT = '/tmp/gh-output';
  process.env.SDLC_ISSUE_NUMBER = '1';
  process.env.PR_NUMBER = '1';
  process.env.EVENT_NAME = 'issue_comment';
  process.env.COMMENT_USER_TYPE = 'User';
  process.env.DEFAULT_BRANCH = 'main';
  process.env.HEAD_REPO = 'owner/repo';
  process.env.BASE_REPO = 'owner/repo';
  mocks.setupRun.mockResolvedValue({
    isSuccess: () => true,
    getErrors: () => [],
    getWarnings: () => [],
  });
  mocks.setupIsSuccess.mockReturnValue(true);
  mocks.setupGetErrors.mockReturnValue([]);
  mocks.setupGetWarnings.mockReturnValue([]);
  mocks.invokerInvoke.mockResolvedValue({
    success: true,
    output: 'claude output',
  });
  fsMocks.promises.rm.mockResolvedValue(undefined);
  fsMocks.promises.mkdir.mockResolvedValue(undefined);
  fsMocks.promises.cp.mockResolvedValue(undefined);
  fsMocks.promises.readdir.mockResolvedValue([]);
  mocks.gitRaw.mockResolvedValue('');
  mocks.gitRevparse.mockRejectedValue(new Error('no merge head'));
});

afterEach(() => {
  process.env = origEnv;
  vi.restoreAllMocks();
});

function newJob(): JobCommands {
  return new JobCommands();
}

describe('isProtected', () => {
  it('matches .github paths', () => {
    expect(isProtected('.github/workflows/ci.yml')).toBe(true);
    expect(isProtected('.github/foo')).toBe(true);
  });
  it('matches sdlc.config.yml', () => {
    expect(isProtected('sdlc.config.yml')).toBe(true);
  });
  it('does not match normal source files', () => {
    expect(isProtected('src/foo.ts')).toBe(false);
    expect(isProtected('tests/cli/CliCommands.test.ts')).toBe(false);
  });
});

describe('JobCommands.stageArtifact', () => {
  it('rm, mkdir, cp dist and node_modules', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const job = newJob();
    await job.stageArtifact();

    expect(fsMocks.promises.rm).toHaveBeenCalledWith(
      '.github/workflow-src/.runtime',
      {
        recursive: true,
        force: true,
      },
    );
    expect(fsMocks.promises.mkdir).toHaveBeenCalledWith(
      '.github/workflow-src/.runtime',
      {
        recursive: true,
      },
    );
    expect(fsMocks.promises.cp).toHaveBeenCalledWith(
      '.github/workflow-src/dist',
      '.github/workflow-src/.runtime',
      { recursive: true },
    );
    expect(fsMocks.promises.cp).toHaveBeenCalledWith(
      '.github/workflow-src/node_modules',
      expect.stringContaining('.runtime/node_modules'),
      { recursive: true, dereference: true },
    );
    // symlink pnpm được materialize thành bản copy thật qua dereference:true.
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('Đã stage runtime artifact vào'),
    );
  });
});

describe('JobCommands.forkCheck', () => {
  it('true: pull_request + headRepo !== baseRepo', async () => {
    process.env.EVENT_NAME = 'pull_request';
    process.env.HEAD_REPO = 'fork/repo';
    process.env.BASE_REPO = 'owner/repo';
    const job = newJob();
    await job.forkCheck();
    expect(fsMocks.appendFileSync).toHaveBeenCalledWith(
      '/tmp/gh-output',
      'is_fork=true\n',
    );
  });
  it('false: not pull_request', async () => {
    process.env.EVENT_NAME = 'push';
    process.env.HEAD_REPO = 'fork/repo';
    const job = newJob();
    await job.forkCheck();
    expect(fsMocks.appendFileSync).toHaveBeenCalledWith(
      '/tmp/gh-output',
      'is_fork=false\n',
    );
  });
  it('false: headRepo equals baseRepo', async () => {
    process.env.EVENT_NAME = 'pull_request';
    process.env.HEAD_REPO = 'owner/repo';
    process.env.BASE_REPO = 'owner/repo';
    const job = newJob();
    await job.forkCheck();
    expect(fsMocks.appendFileSync).toHaveBeenCalledWith(
      '/tmp/gh-output',
      'is_fork=false\n',
    );
  });
  it('false: headRepo empty', async () => {
    process.env.EVENT_NAME = 'pull_request';
    delete process.env.HEAD_REPO;
    const job = newJob();
    await job.forkCheck();
    expect(fsMocks.appendFileSync).toHaveBeenCalledWith(
      '/tmp/gh-output',
      'is_fork=false\n',
    );
  });
});

describe('JobCommands.protectedPaths', () => {
  it('throws when PR_NUMBER invalid', async () => {
    delete process.env.PR_NUMBER;
    const job = newJob();
    await expect(job.protectedPaths()).rejects.toThrow(
      /Lỗi: env PR_NUMBER phải là số PR/,
    );
  });
  it('does not add label when no protected file touched', async () => {
    mocks.pullsListFiles.mockResolvedValue({
      data: [{ filename: 'src/foo.ts' }],
    });
    mocks.listLabelsOnIssue.mockResolvedValue({ data: [{ name: 'bug' }] });
    const job = newJob();
    await job.protectedPaths();
    expect(mocks.addLabels).not.toHaveBeenCalled();
  });
  it('adds label when protected file touched and label missing', async () => {
    mocks.pullsListFiles.mockResolvedValue({
      data: [{ filename: '.github/workflows/ci.yml' }],
    });
    mocks.listLabelsOnIssue.mockResolvedValue({ data: [{ name: 'bug' }] });
    mocks.addLabels.mockResolvedValue({ data: {} });
    const job = newJob();
    await job.protectedPaths();
    expect(mocks.addLabels).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 1,
      labels: ['sdlc:workflow-change'],
    });
  });
  it('does not add label again when already present', async () => {
    mocks.pullsListFiles.mockResolvedValue({
      data: [{ filename: 'sdlc.config.yml' }],
    });
    mocks.listLabelsOnIssue.mockResolvedValue({
      data: [{ name: 'sdlc:workflow-change' }],
    });
    const job = newJob();
    await job.protectedPaths();
    expect(mocks.addLabels).not.toHaveBeenCalled();
  });
  it('paginates listFiles until protected found or fewer than 100', async () => {
    const page1 = { data: Array(100).fill({ filename: 'src/a.ts' }) };
    const page2 = { data: [{ filename: '.github/x.yml' }] };
    mocks.pullsListFiles
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2);
    mocks.listLabelsOnIssue.mockResolvedValue({ data: [] });
    mocks.addLabels.mockResolvedValue({ data: {} });
    const job = newJob();
    await job.protectedPaths();
    expect(mocks.pullsListFiles).toHaveBeenCalledTimes(2);
    expect(mocks.pullsListFiles).toHaveBeenLastCalledWith({
      owner: 'owner',
      repo: 'repo',
      pull_number: 1,
      per_page: 100,
      page: 2,
    });
  });
});

describe('JobCommands.intake', () => {
  it('throws when SDLC_ISSUE_NUMBER invalid', async () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    const job = newJob();
    await expect(job.intake()).rejects.toThrow(
      /Lỗi: SDLC_ISSUE_NUMBER không hợp lệ cho intake/,
    );
  });
  it('calls invokeRole intake and prints output', async () => {
    mocks.invokerInvoke.mockResolvedValue({
      success: true,
      output: 'intake result',
    });
    mocks.postWithState.mockResolvedValue(undefined);
    mocks.addLabels.mockResolvedValue({ data: {} });
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    const job = newJob();
    await job.intake();
    expect(mocks.invokerInvoke).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('intake result\n');
  });
  it('posts intake output + state INTAKE and adds sdlc:intake label', async () => {
    mocks.invokerInvoke.mockResolvedValue({
      success: true,
      output: 'phân tích issue',
    });
    mocks.postWithState.mockResolvedValue(undefined);
    mocks.addLabels.mockResolvedValue({ data: {} });
    mocks.gitFetch.mockResolvedValue(undefined);
    mocks.gitCheckout.mockResolvedValue(undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    const job = newJob();
    await job.intake();
    // postWithState called with output, state (phase INTAKE), issue
    expect(mocks.postWithState).toHaveBeenCalledTimes(1);
    const [postOutput, postState, postIssue] =
      mocks.postWithState.mock.calls[0];
    expect(postOutput).toBe('phân tích issue');
    expect(postState.phase).toBe('intake');
    expect(postState.updated_by).toBe('intake-job');
    expect(postIssue).toBe(1);
    // addLabels called with sdlc:intake
    expect(mocks.addLabels).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 1,
      labels: ['sdlc:intake'],
    });
    // git fetch and checkout for integration branch
    expect(mocks.gitFetch).toHaveBeenCalledWith('origin', 'main');
    expect(mocks.gitCheckout).toHaveBeenCalledWith([
      '-B',
      'issue-1/integration',
      'origin/main',
    ]);
    expect(mocks.gitPush).toHaveBeenCalledWith('origin', 'issue-1/integration');
    // notice logged
    expect(log).toHaveBeenCalledWith(expect.stringContaining('::notice::'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('sdlc:intake'));
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('issue-1/integration'),
    );
    expect(write).toHaveBeenCalledWith('phân tích issue\n');
  });
});

describe('JobCommands.runRoles', () => {
  it('runs all roles and prints outputs', async () => {
    const job = newJob();
    await job.runRoles();
    expect(mocks.invokerInvoke).toHaveBeenCalledTimes(8);
    expect(process.exitCode).toBeUndefined();
  });
  it('stops at first failing role and sets exitCode 1', async () => {
    mocks.invokerInvoke
      .mockResolvedValueOnce({ success: true, output: 'ok' })
      .mockResolvedValueOnce({ success: false, error: 'fail' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const job = newJob();
    await job.runRoles();
    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('po failed'));
  });
});

describe('JobCommands.aggregateSave', () => {
  it('throws when SDLC_ISSUE_NUMBER invalid', async () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    const job = newJob();
    await expect(job.aggregateSave()).rejects.toThrow(
      /Lỗi: SDLC_ISSUE_NUMBER không hợp lệ cho aggregate/,
    );
  });
  it('throws when SOLUTIONS_RESULT invalid', async () => {
    process.env.SOLUTIONS_RESULT = 'maybe';
    const job = newJob();
    await expect(job.aggregateSave()).rejects.toThrow(
      /Lỗi: SOLUTIONS_RESULT phải là/,
    );
  });
  it('saves AWAITING_SELECTION state for success', async () => {
    process.env.SOLUTIONS_RESULT = 'success';
    mocks.stateSave.mockResolvedValue(undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const job = newJob();
    await job.aggregateSave();
    expect(mocks.stateSave).toHaveBeenCalledWith(
      expect.stringContaining('"phase":"awaiting-selection"'),
      1,
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('awaiting-selection'),
    );
  });
  it('saves INTAKE state for failure', async () => {
    process.env.SOLUTIONS_RESULT = 'failure';
    mocks.stateSave.mockResolvedValue(undefined);
    const job = newJob();
    await job.aggregateSave();
    expect(mocks.stateSave).toHaveBeenCalledWith(
      expect.stringContaining('"phase":"intake"'),
      1,
    );
  });
});

describe('JobCommands.combine', () => {
  beforeEach(() => {
    mocks.gitAddConfig.mockClear();
    mocks.gitRaw.mockClear();
    mocks.gitRevparse.mockClear();
  });

  it('throws when GITHUB_REPOSITORY missing', async () => {
    delete process.env.GITHUB_REPOSITORY;
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(
      'Lỗi: GITHUB_REPOSITORY chưa được thiết lập',
    );
  });
  it('throws when DEFAULT_BRANCH missing', async () => {
    delete process.env.DEFAULT_BRANCH;
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(
      'Lỗi: DEFAULT_BRANCH chưa được thiết lập',
    );
  });
  it('throws when issue invalid', async () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    delete process.env.ISSUE;
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/số issue không hợp lệ/);
  });
  it('throws when /combine arg malformed', async () => {
    process.env.COMMENT_BODY = '/combine bad';
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/cần định dạng <n>\+<m>/);
  });
  it('throws when PR from fork', async () => {
    process.env.COMMENT_BODY = '/combine 1+2';
    process.env.HEAD_REPO = 'fork/repo';
    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'fork/repo' } } },
    });
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/Không \/combine PR từ fork/);
  });
  it('throws when head ref missing', async () => {
    process.env.COMMENT_BODY = '/combine 1+2';
    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'owner/repo' }, ref: '' } },
    });
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/Không lấy được branch hợp lệ/);
  });
  it('resolves and merges both PRs', async () => {
    process.env.COMMENT_BODY = '/combine 1+2';
    mocks.pullsGet
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/1' } },
      })
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/2' } },
      })
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/1' } },
      })
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/2' } },
      });
    mocks.gitRaw.mockResolvedValue('');
    mocks.gitRevparse.mockRejectedValue(new Error('no merge head'));
    mocks.stateLoad.mockResolvedValue({ remediation: {} });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const job = newJob();
    await job.combine();

    expect(mocks.gitAddConfig).toHaveBeenCalledWith(
      'user.name',
      'github-actions[bot]',
    );
    expect(mocks.gitRaw).toHaveBeenCalledWith([
      'fetch',
      'origin',
      '--',
      'main',
      'feature/1',
      'feature/2',
    ]);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('đã resolve trên branch'),
    );
  });
});

describe('JobCommands.notify', () => {
  it('prints no auto-merge notice', () => {
    const job = newJob();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    job.notify();
    expect(log).toHaveBeenCalledWith(
      'All merges require human action — no auto-merge.',
    );
  });
});
