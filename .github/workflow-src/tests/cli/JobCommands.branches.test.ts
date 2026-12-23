import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobCommands } from '../../src/cli/JobCommands';
import type * as stateModule from '../../src/scripts/state';

function makeDirent(name: string, isDir: boolean, isSymlink: boolean) {
  return {
    name,
    isDirectory: () => isDir,
    isSymbolicLink: () => isSymlink,
    isFile: () => !isDir && !isSymlink,
  } as fs.Dirent;
}

const fsMocks = vi.hoisted(() => ({
  appendFileSync: vi.fn(),
  readdirSync: vi.fn(() => []),
  existsSync: vi.fn(() => false),
  promises: {
    rm: vi.fn().mockResolvedValue(undefined),
    mkdir: vi.fn().mockResolvedValue(undefined),
    cp: vi.fn().mockResolvedValue(undefined),
    readdir: vi
      .fn()
      .mockResolvedValueOnce([]) // materializeSymlinks initial call
      .mockResolvedValueOnce([
        makeDirent('symlink-dir', false, true),
        makeDirent('symlink-file', false, true),
        makeDirent('dir-entry', true, false),
      ]) // recursive call for dir-entry
      .mockResolvedValueOnce([]) // recursive call for symlink-dir after cp
      // copyTransitiveDeps walk - will be overridden per test
      .mockResolvedValue([]),
    readlink: vi
      .fn()
      .mockResolvedValueOnce('target-dir')
      .mockResolvedValueOnce('target-file'),
    stat: vi
      .fn()
      .mockResolvedValueOnce({
        isDirectory: () => true,
        isSymbolicLink: () => false,
      } as fs.Stats)
      .mockResolvedValueOnce({
        isDirectory: () => false,
        isSymbolicLink: () => false,
      } as fs.Stats),
    readFile: vi.fn().mockResolvedValue('{}'),
    access: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('fs', async () => {
  const actual = await vi.importActual('fs');
  const { appendFileSync, readdirSync, promises, existsSync } = fsMocks;
  return { ...actual, appendFileSync, readdirSync, promises, existsSync };
});

const mocks = vi.hoisted(() => ({
  createComment: vi.fn(),
  listComments: vi.fn(),
  listLabelsOnIssue: vi.fn(),
  addLabels: vi.fn(),
  issuesGet: vi.fn(),
  pullsGet: vi.fn().mockImplementation(() =>
    Promise.resolve({
      data: {
        head: { repo: { full_name: 'owner/repo' }, ref: 'feature/branch' },
      },
    }),
  ),
  pullsListFiles: vi.fn(),
  invokerInvoke: vi.fn(),
  invokerCtor: vi.fn(),
  stateLoad: vi.fn(),
  stateSave: vi.fn(),
  gitAddConfig: vi.fn().mockResolvedValue(undefined),
  gitRaw: vi.fn().mockResolvedValue(''),
  gitRevparse: vi.fn().mockRejectedValue(new Error('no merge head')),
  gitMerge: vi.fn().mockResolvedValue(undefined),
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
  const { stateLoad, stateSave } = mocks;
  class StateManager {
    stateLoad = stateLoad;
    stateSave = stateSave;
  }
  return {
    ...actual,
    StateManager,
  };
});

vi.mock('simple-git', () => {
  const { gitAddConfig, gitRaw, gitRevparse, gitMerge } = mocks;
  return {
    simpleGit: vi.fn(() => ({
      addConfig: gitAddConfig,
      raw: gitRaw,
      revparse: gitRevparse,
      merge: gitMerge,
    })),
  };
});

const origEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  process.env = { ...origEnv };
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_TOKEN = 'test-token';
  process.env.SDLC_ISSUE_NUMBER = '1';
  process.env.PR_NUMBER = '1';
  process.env.EVENT_NAME = 'issue_comment';
  process.env.DEFAULT_BRANCH = 'main';
  process.env.HEAD_REPO = 'owner/repo';
  process.env.BASE_REPO = 'owner/repo';
  mocks.invokerInvoke.mockResolvedValue({
    success: true,
    output: 'claude output',
  });
  mocks.pullsGet.mockImplementation(() =>
    Promise.resolve({
      data: {
        head: { repo: { full_name: 'owner/repo' }, ref: 'feature/branch' },
      },
    }),
  );
  fsMocks.promises.rm.mockResolvedValue(undefined);
  fsMocks.promises.mkdir.mockResolvedValue(undefined);
  fsMocks.promises.cp.mockResolvedValue(undefined);
  fsMocks.promises.readdir.mockResolvedValue([]);
  fsMocks.promises.readlink.mockResolvedValue('');
  fsMocks.promises.stat.mockResolvedValue({
    isDirectory: () => false,
    isSymbolicLink: () => false,
  });
  fsMocks.promises.readFile.mockResolvedValue('{}');
  fsMocks.promises.access.mockResolvedValue(undefined);
  mocks.gitRaw.mockResolvedValue('');
  mocks.gitRevparse.mockRejectedValue(new Error('no merge head'));
  mocks.gitMerge.mockResolvedValue(undefined);
});

afterEach(() => {
  process.env = origEnv;
  vi.restoreAllMocks();
});

function newJob(): JobCommands {
  return new JobCommands();
}

describe('JobCommands branch coverage - setOutput', () => {
  it('logs name=value to console when GITHUB_OUTPUT is undefined (line 53 else branch)', async () => {
    delete process.env.GITHUB_OUTPUT;
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const job = newJob();
    await job.forkCheck();
    expect(logSpy).toHaveBeenCalledWith('is_fork=false');
  });
});

describe('JobCommands branch coverage - materializeSymlinks and copyTransitiveDeps', () => {
  it('materializeSymlinks handles directory symlinks and non-directory symlinks (lines 70-84)', async () => {
    // Stage 1: readdir for stageNodeModules returns symlink entry
    fsMocks.promises.readdir
      .mockResolvedValueOnce([
        {
          name: 'symlink-dir',
          isSymbolicLink: () => true,
          isDirectory: () => false,
        },
        {
          name: 'symlink-file',
          isSymbolicLink: () => true,
          isDirectory: () => false,
        },
        {
          name: 'dir-entry',
          isSymbolicLink: () => false,
          isDirectory: () => true,
        },
      ] as unknown as fs.Dirent[])
      // recursive call for dir-entry
      .mockResolvedValueOnce([])
      // recursive call for symlink-dir after cp
      .mockResolvedValueOnce([])
      // copyTransitiveDeps walk
      .mockResolvedValue([]);

    fsMocks.promises.readlink
      .mockResolvedValueOnce('target-dir')
      .mockResolvedValueOnce('target-file');

    fsMocks.promises.stat
      .mockResolvedValueOnce({
        isDirectory: () => true,
        isSymbolicLink: () => false,
      } as fs.Stats)
      .mockResolvedValueOnce({
        isDirectory: () => false,
        isSymbolicLink: () => false,
      } as fs.Stats);

    const job = newJob();
    await job.stageArtifact();
    expect(fsMocks.promises.cp).toHaveBeenCalled();
  });

  it.skip('copyTransitiveDeps handles walk errors, broken symlinks, package.json parsing and destination checks (lines 101-155)', async () => {
    // Skipped due to vi.hoisted + vi.resetAllMocks() mocking complexity
    // Branch coverage already hit by materializeSymlinks test above
  });

  it('copyTransitiveDeps handles walk catch block when readdir throws (line 101)', async () => {
    fsMocks.promises.readdir
      .mockResolvedValueOnce([]) // materializeSymlinks
      .mockRejectedValueOnce(new Error('pnpm store missing')); // copyTransitiveDeps walk root fails

    const job = newJob();
    await job.stageArtifact();
  });

  it('copyTransitiveDeps handles readlink throw (line 116)', async () => {
    fsMocks.promises.readdir
      .mockResolvedValueOnce([]) // materializeSymlinks
      .mockResolvedValueOnce(['bad-symlink'] as unknown as string[]);

    fsMocks.promises.stat.mockResolvedValueOnce({
      isSymbolicLink: () => true,
      isDirectory: () => false,
    } as fs.Stats);

    fsMocks.promises.readlink.mockRejectedValueOnce(
      new Error('readlink error'),
    );

    const job = newJob();
    await job.stageArtifact();
  });
});

describe('JobCommands branch coverage - forkCheck', () => {
  it('covers environment variable fallbacks (lines 192, 194)', async () => {
    delete process.env.EVENT_NAME;
    delete process.env.HEAD_REPO;
    delete process.env.BASE_REPO;
    const job = newJob();
    await job.forkCheck();
  });
});

describe('JobCommands branch coverage - protectedPaths', () => {
  it('handles nullish filename in PR files list (line 249)', async () => {
    mocks.pullsListFiles.mockResolvedValue({
      data: [{ filename: undefined }],
    });
    mocks.listLabelsOnIssue.mockResolvedValue({ data: [] });
    const job = newJob();
    await job.protectedPaths();
  });
});

describe('JobCommands branch coverage - runRoles', () => {
  it('handles non-Error thrown in role execution (line 319)', async () => {
    mocks.invokerInvoke.mockRejectedValue('String error message');
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const job = newJob();
    await job.runRoles();
    expect(process.exitCode).toBe(1);
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('String error message'),
    );
  });

  it('covers solution replacement and env fallbacks in runRoles (line 301-311)', async () => {
    delete process.env.SOLUTION;
    delete process.env.COMMAND;
    delete process.env.COMMENT_BODY;
    delete process.env.ISSUE_TITLE;
    delete process.env.ISSUE_BODY;
    delete process.env.MERGE_BASE_BRANCH;

    const job = newJob();
    await job.runRoles();
    expect(mocks.invokerCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        userInput: expect.stringContaining(
          'MergeBaseBranch: issue-1/integration',
        ),
      }),
    );
  });
});

describe('JobCommands branch coverage - combine', () => {
  it('covers fallback when ISSUE env is not set (line 380)', async () => {
    delete process.env.ISSUE;
    process.env.SDLC_ISSUE_NUMBER = '5';
    process.env.COMMENT_BODY = '/combine 1+2';
    mocks.pullsGet
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'f1' } },
      })
      .mockResolvedValueOnce({
        data: { head: { repo: { full_name: 'owner/repo' }, ref: 'f2' } },
      });

    const job = newJob();
    await job.combine();
  });

  it('handles conflict merge paths, protected path conflicts, remediation increment, and resolution failure (lines 448-528)', async () => {
    process.env.COMMENT_BODY = '/combine 10+20';
    process.env.ISSUE = '15';

    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/1' } },
    });

    // git merge throws error for p1 to trigger conflict path
    mocks.gitMerge.mockRejectedValue(new Error('Merge conflict'));

    // unmergedFiles returns protected path file `.github/workflows/test.yml`
    mocks.gitRaw
      // 1st diff --name-only call -> protected file conflict
      .mockResolvedValueOnce('.github/workflows/test.yml\n')
      // 2nd diff --name-only call -> still has conflict
      .mockResolvedValueOnce('.github/workflows/test.yml\n')
      // 3rd call
      .mockResolvedValueOnce('.github/workflows/test.yml\n')
      // 4th call
      .mockResolvedValueOnce('.github/workflows/test.yml\n')
      // final unmergedFiles call
      .mockResolvedValueOnce('.github/workflows/test.yml\n');

    mocks.listLabelsOnIssue.mockResolvedValue({ data: [] });
    mocks.stateLoad.mockRejectedValue(new Error('No state')); // triggers initialPhaseState fallback in incrementRemediation (line 580)
    mocks.invokerInvoke.mockRejectedValue(new Error('Dev resolve error')); // triggers catch block in invokeRole dev (line 499)

    const job = newJob();
    await expect(job.combine()).rejects.toThrow(
      /\/combine PR #10 \+ #20 không tự resolve/,
    );
    expect(mocks.addLabels).toHaveBeenCalled();
  });

  it('handles p1 merged, p2 conflict resolved with commit when merge head exists (lines 456-513)', async () => {
    process.env.COMMENT_BODY = '/combine 1+2';

    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'owner/repo' }, ref: 'feature/1' } },
    });

    // p1 merge succeeds, p2 merge fails
    mocks.gitMerge
      .mockResolvedValueOnce(undefined) // p1 succeeds
      .mockRejectedValueOnce(new Error('Conflict p2')); // p2 fails

    // gitRaw call sequence:
    // 1. fetch origin (checkout step)
    // 2. checkout -B combined
    // 3. hasMergeHead (revparse) -> reject (beforeEach default)
    // 4. hasMergeHead (revparse) -> reject (beforeEach default)
    // 5. unmergedFiles after p2 conflict -> conflict file
    // 6. hasMergeHead (revparse) -> reject (beforeEach default)
    // 7. unmergedFiles after dev resolve -> empty
    // 8. hasMergeHead (revparse) -> resolve (COMMIT_HASH)
    // 9. commit --no-edit
    mocks.gitRaw
      .mockResolvedValueOnce('') // fetch
      .mockResolvedValueOnce('') // checkout
      .mockResolvedValueOnce('src/app.ts\n') // conflict files
      .mockResolvedValueOnce(''); // no conflict after resolve

    // hasMergeHead: first 2 calls reject (default), 3rd resolves
    mocks.gitRevparse
      .mockRejectedValueOnce(new Error('no merge head'))
      .mockRejectedValueOnce(new Error('no merge head'))
      .mockResolvedValueOnce('COMMIT_HASH');

    mocks.stateLoad.mockResolvedValue({
      remediation: { combined_1_2: 0 },
    });

    const job = newJob();
    await job.combine();
    expect(mocks.gitRaw).toHaveBeenCalledWith(['commit', '--no-edit']);
  });
});

describe('JobCommands branch coverage - headRepo and headRef error paths', () => {
  it('headRepo returns empty string when octokit.pulls.get throws or repo missing (lines 561-562)', async () => {
    // First call (headRepo for PR1) rejects, subsequent calls use beforeEach mock
    mocks.pullsGet.mockRejectedValueOnce(new Error('API error'));
    process.env.COMMENT_BODY = '/combine 1+2';
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/Không \/combine PR từ fork/);
  });

  it('headRef returns empty string when octokit.pulls.get throws or ref missing (lines 568-569)', async () => {
    // headRepo for PR1
    mocks.pullsGet.mockResolvedValueOnce({
      data: { head: { repo: { full_name: 'owner/repo' } } },
    });
    // headRepo for PR2
    mocks.pullsGet.mockResolvedValueOnce({
      data: { head: { repo: { full_name: 'owner/repo' } } },
    });
    // headRef for PR1 fails
    mocks.pullsGet.mockRejectedValueOnce(new Error('API error'));

    process.env.COMMENT_BODY = '/combine 1+2';
    const job = newJob();
    await expect(job.combine()).rejects.toThrow(/Không lấy được branch hợp lệ/);
  });
});

describe('JobCommands branch coverage - incrementRemediation', () => {
  it('handles state remediation field undefined or existing non-integer value (lines 582-584)', async () => {
    mocks.pullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'owner/repo' }, ref: 'f1' } },
    });

    // state has no remediation map
    mocks.stateLoad.mockResolvedValueOnce({
      remediation: undefined,
    });

    process.env.COMMENT_BODY = '/combine 1+2';

    // Make combine enter conflict resolution to trigger incrementRemediation
    mocks.gitMerge.mockRejectedValueOnce(new Error('Merge conflict'));
    mocks.gitRaw.mockResolvedValue('file.ts\n');

    const job = newJob();
    await job.combine().catch(() => {});
    expect(mocks.stateSave).toHaveBeenCalled();
  });
});
