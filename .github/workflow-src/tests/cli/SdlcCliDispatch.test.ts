import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SdlcCli } from '../../src/cli';

const fsMocks = vi.hoisted(() => ({
  appendFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  readdirSync: vi.fn(() => []),
  rm: vi.fn(),
  mkdir: vi.fn(),
  cp: vi.fn(),
  promises: {
    readdir: vi.fn().mockResolvedValue([]),
    readlink: vi.fn().mockResolvedValue(''),
    stat: vi.fn().mockResolvedValue({ isDirectory: () => false }),
  },
}));

vi.mock('fs', () => ({
  appendFileSync: fsMocks.appendFileSync,
  writeFileSync: fsMocks.writeFileSync,
  readdirSync: fsMocks.readdirSync,
  existsSync: vi.fn(() => false),
  readFileSync: vi.fn(() => ''),
  promises: {
    rm: fsMocks.rm,
    mkdir: fsMocks.mkdir,
    cp: fsMocks.cp,
    readdir: fsMocks.promises.readdir,
    readlink: fsMocks.promises.readlink,
    stat: fsMocks.promises.stat,
  },
}));

vi.mock('@octokit/rest', () => {
  class Octokit {
    rest = {
      issues: {
        createComment: vi.fn(),
        listComments: vi.fn(() => Promise.resolve('[]')),
        listLabelsOnIssue: vi.fn(() => Promise.resolve([])),
        addLabels: vi.fn(),
        get: vi.fn(() => Promise.resolve({ data: {} })),
      },
      pulls: {
        get: vi.fn(() => Promise.resolve({ data: null })),
        listFiles: vi.fn(() => Promise.resolve({ data: [] })),
      },
    };
  }
  return { Octokit };
});

vi.mock('../../src/scripts/state', async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    '../../src/scripts/state',
  );
  return {
    ...actual,
    StateManager: class {
      async stateSave(json: string, issue: number) {
        savedStates.push(json);
        void issue;
      }
      async stateLoad() {
        return {
          version: 1,
          issue: 7,
          phase: 'intake',
          auto_step: 1,
          solutions: [],
          selected: null,
          combined_pr: null,
          remediation: {},
          updated_at: new Date().toISOString(),
          updated_by: 'test',
        };
      }
    },
  };
});

const savedStates: string[] = [];

vi.mock('../../src/scripts/claude_invoke', () => {
  class ClaudeInvoker {
    constructor(opts: { role: string; userInput: string }) {
      void opts;
    }
    async invoke() {
      return { success: true, output: 'ok' };
    }
  }
  class ConfigReader {
    static getMergeBaseBranch(): string | undefined {
      return process.env.MERGE_BASE_BRANCH;
    }
  }
  return { ClaudeInvoker, ConfigReader };
});

vi.mock('../../src/scripts/claude_setup', () => {
  class ClaudeSetupOrchestrator {
    async run() {
      return {
        isSuccess: () => true,
        getErrors: () => [],
        getWarnings: () => [],
      };
    }
  }
  return { ClaudeSetupOrchestrator };
});

vi.mock('simple-git', () => {
  const chain = new Proxy(function () {}, {
    get: () => chain,
    apply: () => Promise.resolve(''),
  });
  return { simpleGit: () => chain };
});

const origEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  process.env = { ...origEnv };
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_OUTPUT = '/tmp/fake-output';
  fsMocks.promises.readdir.mockResolvedValue([]);
  fsMocks.promises.readlink.mockResolvedValue('');
  fsMocks.promises.stat.mockResolvedValue({ isDirectory: () => false });
  delete process.env.SDLC_ISSUE_NUMBER;
});

afterEach(() => {
  process.env = origEnv;
  vi.unstubAllEnvs?.();
});

describe('SdlcCli job command dispatch (regression)', () => {
  it('dispatches stage-artifact instead of Usage', async () => {
    const cli = new SdlcCli();
    await expect(cli.main(['stage-artifact'])).resolves.toBeUndefined();
    expect(fsMocks.rm).toHaveBeenCalled();
    expect(fsMocks.cp).toHaveBeenCalled();
  });

  it('dispatches fork-check and writes is_fork output', async () => {
    process.env.EVENT_NAME = 'pull_request';
    process.env.HEAD_REPO = 'fork/repo';
    process.env.BASE_REPO = 'owner/repo';
    const cli = new SdlcCli();
    await cli.main(['fork-check']);
    const out = fsMocks.appendFileSync.mock.calls
      .map(c => String(c[1]))
      .join('\n');
    expect(out).toContain('is_fork=true');
  });

  it('dispatches notify (no auto-merge) instead of Usage', async () => {
    const cli = new SdlcCli();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(cli.main(['notify'])).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('no auto-merge'));
    log.mockRestore();
  });

  it('dispatches aggregate-save and writes AWAITING_SELECTION on success', async () => {
    process.env.SDLC_ISSUE_NUMBER = '7';
    process.env.SOLUTIONS_RESULT = 'success';
    const cli = new SdlcCli();
    await cli.main(['aggregate-save']);
    expect(savedStates).toHaveLength(1);
    expect(savedStates[0]).toContain('awaiting-selection');
  });

  it('dispatches protected-paths and writes touch output', async () => {
    process.env.PR_NUMBER = '3';
    const cli = new SdlcCli();
    await cli.main(['protected-paths']);
    const out = fsMocks.appendFileSync.mock.calls
      .map(c => String(c[1]))
      .join('\n');
    expect(out).toContain('touch=');
  });

  it('dispatches run-roles and invokes roles in order', async () => {
    process.env.SDLC_ISSUE_NUMBER = '7';
    process.env.COMMAND = '/auto';
    process.env.SOLUTION = 'sol-1';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const cli = new SdlcCli();
    await cli.main(['run-roles']);
    const calls = log.mock.calls.map(c => String(c[0])).join('\n');
    expect(calls).toMatch(/Running role: intake/);
    expect(calls).toMatch(/Running role: qa/);
    log.mockRestore();
  });
});
