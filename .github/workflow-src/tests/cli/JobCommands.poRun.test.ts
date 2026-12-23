import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobCommands } from '../../src/cli/JobCommands';
import { PoFlow } from '../../src/scripts/po/PoFlow';
import type { StateProps } from '../../src/scripts/state';

vi.mock('../../src/scripts/po/PoFlow', () => ({
  PoFlow: {
    run: vi.fn(async () => undefined),
  },
}));

const mockedPoFlowRun = vi.mocked(PoFlow.run);

const fakeCommands = {
  isWriteUser: vi.fn(async () => true),
};

const fakeStore = {
  stateLoad: vi.fn(async (): Promise<StateProps> => ({
    version: 1,
    issue: 1,
    phase: 'intake',
    auto_step: 1,
    solutions: [],
    selected: null,
    combined_pr: null,
    remediation: {},
    updated_at: '',
    updated_by: 'test',
  })),
  stateSave: vi.fn(async () => undefined),
};

function newJob(): JobCommands {
  const job = new JobCommands();
  job.commands = fakeCommands;
  job.store = fakeStore;
  return job;
}

describe('JobCommands.poRun', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    mockedPoFlowRun.mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllEnvs();
  });

  it('throws when SDLC_ISSUE_NUMBER is missing', async () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    const job = newJob();
    await expect(job.poRun()).rejects.toThrow(/SDLC_ISSUE_NUMBER không hợp lệ/);
  });

  it('throws when SDLC_ISSUE_NUMBER is not an integer', async () => {
    process.env.SDLC_ISSUE_NUMBER = 'abc';
    process.env.COMMENT_BODY = '';
    process.env.COMMENT_USER = '';
    process.env.DEFAULT_BRANCH = 'main';
    const job = newJob();
    await expect(job.poRun()).rejects.toThrow(/SDLC_ISSUE_NUMBER không hợp lệ/);
  });

  it('throws when SDLC_ISSUE_NUMBER is zero or negative', async () => {
    process.env.SDLC_ISSUE_NUMBER = '0';
    process.env.COMMENT_BODY = '';
    process.env.COMMENT_USER = '';
    process.env.DEFAULT_BRANCH = 'main';
    const job = newJob();
    await expect(job.poRun()).rejects.toThrow(/SDLC_ISSUE_NUMBER không hợp lệ/);
  });

  it('passes parsed input to PoFlow.run', async () => {
    process.env = {
      ...originalEnv,
      SDLC_ISSUE_NUMBER: '42',
      COMMENT_BODY: '/po feedback',
      COMMENT_USER: 'tester',
      DEFAULT_BRANCH: 'main',
    };
    const job = newJob();
    await job.poRun();
    expect(mockedPoFlowRun).toHaveBeenCalledWith(job, {
      issue: 42,
      body: '/po feedback',
      actor: 'tester',
      defaultBranch: 'main',
    });
  });

  it('defaults missing COMMENT_BODY/COMMENT_USER/DEFAULT_BRANCH to empty strings', async () => {
    process.env.SDLC_ISSUE_NUMBER = '7';
    delete process.env.COMMENT_BODY;
    delete process.env.COMMENT_USER;
    delete process.env.DEFAULT_BRANCH;
    const job = newJob();
    await job.poRun();
    expect(mockedPoFlowRun).toHaveBeenCalledWith(job, {
      issue: 7,
      body: '',
      actor: '',
      defaultBranch: '',
    });
  });

  it('delegates through PoFlow.run with the job instance (octokit plumbing)', async () => {
    process.env = {
      ...originalEnv,
      SDLC_ISSUE_NUMBER: '42',
      COMMENT_BODY: '/po',
      COMMENT_USER: 'u',
      DEFAULT_BRANCH: 'main',
      GITHUB_REPOSITORY: 'owner/repo',
    };
    const job = newJob();
    await job.poRun();
    expect(mockedPoFlowRun).toHaveBeenCalledWith(
      job,
      expect.objectContaining({ issue: 42 }),
    );
  });
});
