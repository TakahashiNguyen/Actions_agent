import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobCommands } from '../../src/cli/JobCommands';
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
  invokerCtor: vi.fn(),
  stateLoad: vi.fn(),
  stateSave: vi.fn(),
  postWithState: vi.fn(),
  gitAddConfig: vi.fn().mockResolvedValue(undefined),
  gitRaw: vi.fn().mockResolvedValue(''),
  gitRevparse: vi.fn().mockRejectedValue(new Error('no merge head')),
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
      invokerCtor(opts);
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
  const { gitAddConfig, gitRaw, gitRevparse } = mocks;
  return {
    simpleGit: vi.fn(() => ({
      addConfig: gitAddConfig,
      raw: gitRaw,
      revparse: gitRevparse,
      merge: vi.fn().mockResolvedValue(undefined),
    })),
  };
});

const origEnv = { ...process.env };

const ROLES = [
  'intake',
  'po',
  'architect',
  'security',
  'devops',
  'dev',
  'tester',
  'qa',
];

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

describe('JobCommands.runRoles — solution matrix context', () => {
  it('truyền SOLUTION và MERGE_BASE_BRANCH vào input của cả 8 role', async () => {
    process.env.SOLUTION = 'sol-2';
    process.env.MERGE_BASE_BRANCH = 'sdlc/issue-1/sol-2';
    const job = newJob();
    await job.runRoles();

    expect(mocks.invokerCtor).toHaveBeenCalledTimes(8);
    const inputs = mocks.invokerCtor.mock.calls.map(c => c[0].userInput);
    const roles = mocks.invokerCtor.mock.calls.map(c => c[0].role);
    expect(roles).toEqual(ROLES);
    for (const input of inputs) {
      expect(input).toContain('Solution: sol-2');
      expect(input).toContain('MergeBaseBranch: sdlc/issue-1/sol-2');
      expect(input).toContain('Issue #1');
    }
  });

  it('ghi context rỗng khi SOLUTION/MERGE_BASE_BRANCH không có', async () => {
    const job = newJob();
    await job.runRoles();

    expect(mocks.invokerCtor).toHaveBeenCalledTimes(8);
    const input = mocks.invokerCtor.mock.calls[0][0].userInput;
    expect(input).toContain('Solution: ');
    // MERGE_BASE_BRANCH defaults to issue-1/integration when not set
    expect(input).toContain('MergeBaseBranch: issue-1/integration');
  });

  it('dừng ở role thất bại đầu tiên, ::error:: có solution context', async () => {
    process.env.SOLUTION = 'sol-3';
    mocks.invokerInvoke
      .mockResolvedValueOnce({ success: true, output: 'ok intake' })
      .mockResolvedValueOnce({ success: true, output: 'ok po' })
      .mockResolvedValueOnce({ success: false, error: 'architect fail' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const job = newJob();
    await job.runRoles();

    expect(mocks.invokerInvoke).toHaveBeenCalledTimes(3);
    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('::error::Role architect failed for sol-3'),
    );
  });
});
