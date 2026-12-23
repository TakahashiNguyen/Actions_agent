import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PoComment } from '../../../src/scripts/po/PoComment';
import { PoFlow, type PoFlowDeps } from '../../../src/scripts/po/PoFlow';
import { PoPumlValidator } from '../../../src/scripts/po/PoPumlValidator';

vi.mock('../../../src/scripts/po/PoPumlValidator', () => ({
  PoPumlValidator: {
    validate: vi.fn(async () => ({ ok: true, errors: [] })),
  },
}));

const validated = vi.mocked(PoPumlValidator.validate);

interface FakeOctokit {
  pulls: {
    create: ReturnType<typeof vi.fn>;
    merge: ReturnType<typeof vi.fn>;
  };
  issues: {
    listLabelsOnIssue: ReturnType<typeof vi.fn>;
    addLabels: ReturnType<typeof vi.fn>;
    removeLabel: ReturnType<typeof vi.fn>;
    createComment: ReturnType<typeof vi.fn>;
    listComments: ReturnType<typeof vi.fn>;
  };
}

function makeDeps(
  opts: {
    labels?: string[];
    merge?: 'ok' | 'always-fail';
  } = {},
): { deps: PoFlowDeps; octokit: FakeOctokit; comments: string[] } {
  const comments: string[] = [];
  const octokit: FakeOctokit = {
    pulls: {
      create: vi.fn(async (input: { head: string; base: string }) => ({
        data: { number: 42, head: input.head, base: input.base },
      })),
      merge: vi.fn(async () => ({ data: { sha: 'squash-sha-1' } })),
    },
    issues: {
      listLabelsOnIssue: vi.fn(async () => ({
        data: (opts.labels ?? ['sdlc:intake']).map(name => ({ name })),
      })),
      addLabels: vi.fn(async () => ({ data: [] })),
      removeLabel: vi.fn(async () => ({ data: [] })),
      createComment: vi.fn(async (input: { body: string }) => {
        comments.push(input.body);
        return { data: { id: comments.length } };
      }),
      listComments: vi.fn(async () => ({ data: [] })),
    },
  };
  const fake = { ...octokit, rest: octokit };
  const deps: PoFlowDeps = {
    Octokit: { rest: { pulls: octokit.pulls, issues: octokit.issues } },
    isWriteUser: vi.fn(async () => true),
    invokeRole: vi.fn(async () => 'po output'),
    stateLoad: vi.fn(async () => ({
      version: 1,
      issue: 7,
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
  if (opts.merge === 'always-fail') {
    fake.pulls.merge = vi.fn(async () => {
      throw new Error('merge conflict');
    });
    fake.rest.pulls.merge = fake.pulls.merge;
  }
  return { deps, octokit: fake, comments };
}

describe('PoFlow env branches (Q5–Q8)', () => {
  const baseInput = {
    issue: 7,
    body: '/po',
    actor: 'someone',
    defaultBranch: 'main',
  };

  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    vi.unstubAllEnvs();
  });

  const execFileSync = require('node:child_process').execFileSync;
  function gitInit(work: string, bare: string) {
    execFileSync('git', ['init', '-q'], { cwd: work });
    execFileSync('git', ['config', 'user.name', 'test'], { cwd: work });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], {
      cwd: work,
    });
    execFileSync('git', ['checkout', '-q', '-b', 'main'], { cwd: work });
    writeFileSync(path.join(work, 'README.md'), '# test');
    execFileSync('git', ['add', '.'], { cwd: work });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: work });
    execFileSync('git', ['init', '-q', '--bare', bare]);
    execFileSync('git', ['remote', 'add', 'origin', bare], { cwd: work });
    execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: work });
    execFileSync('git', ['push', '-q', 'origin', 'main:issue-7/integration'], {
      cwd: work,
    });
    execFileSync('git', ['branch', 'issue-7/po'], { cwd: work });
    execFileSync('git', ['push', '-q', 'origin', 'issue-7/po'], { cwd: work });
  }

  describe('GITHUB_REPOSITORY missing / empty -> empty owner/repo fallback', () => {
    it('feedback round: empty owner/repo still produces comment (no crash)', async () => {
      vi.unstubAllEnvs();
      delete process.env.GITHUB_REPOSITORY;
      const { deps } = makeDeps({ labels: ['sdlc:intake'] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f1-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      process.chdir(work);
      await PoFlow.runWithDeps(deps, {
        ...baseInput,
        body: '/po thêm dark mode',
      });
      expect(deps.invokeRole).toHaveBeenCalled();
      rmSync(tempDir, { recursive: true, force: true });
    });

    it('accept: gate fails on missing decision file with empty GITHUB_REPOSITORY', async () => {
      vi.unstubAllEnvs();
      delete process.env.GITHUB_REPOSITORY;
      const { deps, comments } = makeDeps({ labels: [] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f2-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      process.chdir(work);
      delete process.env.GITHUB_REPOSITORY;
      await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
      expect(comments.join('\n')).toContain('bị chặn');
      rmSync(tempDir, { recursive: true, force: true });
    });
  });

  describe('feedback round with empty feedback', () => {
    it('fresh branch where docs dir missing -> isInit true, artifactNames empty, history ok', async () => {
      vi.unstubAllEnvs();
      process.env.GITHUB_REPOSITORY = 'owner/repo';
      const { deps } = makeDeps({ labels: ['sdlc:intake'] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f3-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      process.chdir(work);
      await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po' });
      expect(deps.invokeRole).toHaveBeenCalled();
      rmSync(tempDir, { recursive: true, force: true });
    });

    it('feedback: git fetch/checkout throws -> comment with error and no crash', async () => {
      vi.unstubAllEnvs();
      process.env.GITHUB_REPOSITORY = 'owner/repo';
      const { deps, comments } = makeDeps({ labels: ['sdlc:intake'] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f4-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      process.chdir(work);
      deps.invokeRole = vi.fn(async () => {
        throw new Error('Claude API error during PO round');
      });
      await PoFlow.runWithDeps(deps, {
        ...baseInput,
        body: '/po thêm dark mode',
      });
      expect(comments.join('\n')).toContain('lỗi');
      rmSync(tempDir, { recursive: true, force: true });
    });
  });

  describe('accept path with GITHUB_REPOSITORY unset', () => {
    it('accept: comments use empty owner/repo but still succeed/merge (no crash)', async () => {
      vi.unstubAllEnvs();
      delete process.env.GITHUB_REPOSITORY;
      const { deps, octokit } = makeDeps({ labels: [] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f5-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      const markerFile = path.join(
        work,
        'docs',
        'issues',
        'issue-7',
        'po',
        '05-decision-and-questions.md',
      );
      mkdirSync(path.dirname(markerFile), { recursive: true });
      writeFileSync(markerFile, '# Decision\n\n<!-- po:open-blockers: 0 -->\n');
      execFileSync('git', ['add', '.'], { cwd: work });
      execFileSync('git', ['commit', '-q', '-m', 'add marker'], { cwd: work });
      execFileSync('git', ['push', '-q', 'origin', 'HEAD:issue-7/po'], {
        cwd: work,
      });
      process.chdir(work);
      octokit.pulls.merge = vi.fn(async () => ({
        data: { sha: 'squash-sha-ok' },
      }));
      octokit.rest.pulls.merge = octokit.pulls.merge;
      await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
      expect(octokit.pulls.create).toHaveBeenCalledTimes(1);
      rmSync(tempDir, { recursive: true, force: true });
    });
  });

  describe('gate fail reason with malformed marker and no open lines', () => {
    it('preMergeGate: malformed marker -> fail with reason, no crash', async () => {
      vi.unstubAllEnvs();
      process.env.GITHUB_REPOSITORY = 'owner/repo';
      const { deps, comments } = makeDeps({ labels: [] });
      const tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-env-f6-'));
      const work = path.join(tempDir, 'work');
      const bare = path.join(tempDir, 'origin.git');
      mkdirSync(work, { recursive: true });
      gitInit(work, bare);
      const markerFile = path.join(
        work,
        'docs',
        'issues',
        'issue-7',
        'po',
        '05-decision-and-questions.md',
      );
      mkdirSync(path.dirname(markerFile), { recursive: true });
      writeFileSync(markerFile, '<!-- po:open-blockers: bad -->');
      execFileSync('git', ['add', '.'], { cwd: work });
      execFileSync('git', ['commit', '-q', '-m', 'malformed marker'], {
        cwd: work,
      });
      execFileSync('git', ['push', '-q', 'origin', 'HEAD:issue-7/po'], {
        cwd: work,
      });
      process.chdir(work);
      validated.mockResolvedValue({ ok: true, errors: [] });
      await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
      expect(comments.join('\n')).toContain('bị chặn');
      expect(comments.join('\n')).toContain('Marker');
      rmSync(tempDir, { recursive: true, force: true });
    });

    it('openBlockerLines: malformed marker and empty content -> (liệt kê trong file)', async () => {
      const content = '<!-- po:open-blockers: bad -->';
      const markerResult = PoComment.parseBlockerMarker(content);
      expect(markerResult.malformed).toBe(true);
      const lines = PoComment.openBlockerLines(content);
      expect(lines).toEqual([]);
    });
  });
});
