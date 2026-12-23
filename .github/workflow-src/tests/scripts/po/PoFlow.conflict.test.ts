import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  const defaultLabels = ['sdlc:intake'];
  const labelsToUse = opts.labels ?? defaultLabels;
  const octokit = {
    pulls: {
      create: vi.fn(async (input: { head: string; base: string }) => ({
        data: { number: 42, head: input.head, base: input.base },
      })),
      merge: vi.fn(async () => ({ data: { sha: 'squash-sha-1' } })),
    },
    issues: {
      listLabelsOnIssue: vi.fn(async () => ({
        data: labelsToUse.map(name => ({ name })),
      })),
      addLabels: vi.fn(async () => ({ data: [] })),
      removeLabel: vi.fn(async () => ({ data: [] })),
      createComment: vi.fn(async (input: { body: string }) => {
        comments.push(input.body);
        return { data: { id: comments.length } };
      }),
      listComments: vi.fn(async () => ({ data: [] })),
    },
  } satisfies FakeOctokit;
  const fake = { ...octokit, rest: octokit };
  const deps: PoFlowDeps = {
    Octokit: { rest: { pulls: octokit.pulls, issues: octokit.issues } },
    isWriteUser: vi.fn(async () => true),
    invokeRole: vi.fn(async () => 'po output'),
    stateLoad: vi.fn(async () => ({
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
  if (opts.merge === 'always-fail') {
    fake.pulls.merge = vi.fn(async () => {
      throw new Error('merge conflict');
    });
    fake.rest.pulls.merge = fake.pulls.merge;
  }
  return { deps, octokit: fake, comments };
}

const baseInput = {
  issue: 7,
  body: '/po',
  actor: 'someone',
  defaultBranch: 'main',
};

const marker = '<!-- po:open-blockers: 0 -->';

let tempDir = '';
const originalCwd = process.cwd();

function setupGitRepos(): void {
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-conf-'));
  const work = path.join(tempDir, 'work');
  const bare = path.join(tempDir, 'origin.git');
  const fs = require('node:fs') as typeof import('node:fs');
  const execFileSync = require('node:child_process').execFileSync;
  fs.mkdirSync(work, { recursive: true });
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, stdio: 'pipe' });
  git(work, 'init', '-q');
  git(work, 'config', 'user.name', 'test');
  git(work, 'config', 'user.email', 'test@example.com');
  git(work, 'checkout', '-q', '-b', 'main');
  const file = path.join(
    work,
    'docs',
    'issues',
    'issue-7',
    'po',
    '05-decision-and-questions.md',
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `# Decision\n\n${marker}\n`);
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'init');
  git(work, 'branch', 'issue-7/po');
  git(work, 'init', '-q', '--bare', bare);
  git(work, 'remote', 'add', 'origin', bare);
  git(
    work,
    'push',
    '-q',
    'origin',
    'main:refs/heads/main',
    'main:refs/heads/issue-7/integration',
    'refs/heads/issue-7/po:refs/heads/issue-7/po',
  );
  git(work, 'checkout', '-q', '-B', 'issue-7/po', 'origin/issue-7/po');
}

function writeDocs(dir: string, content: string): void {
  const file = path.join(dir, '05-decision-and-questions.md');
  const fs = require('node:fs') as typeof import('node:fs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function chdirWork(): void {
  process.chdir(path.join(tempDir, 'work'));
}

describe('PoFlow conflict resolution & retry (Q7)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
    validated.mockResolvedValue({ ok: true, errors: [] });
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    setupGitRepos();
    chdirWork();
    writeDocs('docs/issues/issue-7/po', `# Decision\n\n${marker}\n`);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(tempDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('accept: isWriteUser returns false -> reject comment (covers isWriteUser branch)', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    deps.isWriteUser = vi.fn(async () => false);
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('Từ chối');
    expect(comments.join('\n')).toContain('không có quyền write');
  });

  it('feedback: invokeRole error -> comment error but no crash (covers catch branch)', async () => {
    const { deps, comments } = makeDeps({
      labels: ['sdlc:intake', 'po:waiting-for-feedback'],
    });
    deps.invokeRole = vi.fn(async () => {
      throw new Error('Claude API error');
    });
    await PoFlow.runWithDeps(deps, {
      ...baseInput,
      body: '/po thêm dark mode',
    });
    expect(comments.join('\n')).toContain('PO');
    expect(comments.join('\n')).toContain('lỗi');
  });

  it('accept: gate fails on missing decision file (covers readDocFile null branch)', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    const fs = require('node:fs') as typeof import('node:fs');
    fs.unlinkSync('docs/issues/issue-7/po/05-decision-and-questions.md');
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on malformed marker (covers marker.malformed branch)', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    writeDocs(
      'docs/issues/issue-7/po',
      '# Decision\n\n<!-- po:open-blockers: bad -->\n',
    );
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on marker count > 0 (covers marker.count > 0 branch)', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    writeDocs(
      'docs/issues/issue-7/po',
      '# Decision\n\n<!-- po:open-blockers: 1 -->\n- blocker: need info\n',
    );
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on PlantUML error (covers puml.ok === false branch)', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    validated.mockResolvedValue({ ok: false, errors: ['syntax error'] });
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('PlantUML validator chặn merge');
  });

  it('accept: merge succeeds on 3rd attempt after conflicts (covers line 302 retry loop)', async () => {
    let callCount = 0;
    const { deps, octokit, comments } = makeDeps();
    octokit.pulls.merge = vi.fn(async () => {
      callCount++;
      if (callCount < 3) throw new Error('conflict');
      return { data: { sha: 'final-sha' } };
    });
    // Stub invokeRole to "resolve" conflicts
    deps.invokeRole = vi.fn(async () => 'resolved');

    // Setup git conflict to ensure resolveConflict is called
    const fs = require('node:fs') as typeof import('node:fs');
    const execFileSync = require('node:child_process').execFileSync;
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: process.cwd(), stdio: 'pipe' });
    git(['checkout', '-B', 'issue-7/po', 'origin/issue-7/integration']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'a');
    git(['add', '.']);
    git(['commit', '-m', 'a']);
    git(['checkout', '-B', 'issue-7/po', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'b');
    git(['add', '.']);
    git(['commit', '-m', 'b']);
    git(['push', 'origin', 'issue-7/po', '--force']);

    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(callCount).toBe(3);
    expect(comments.join('\n')).toContain('final-sha');
  });

  it('accept: merge fails exhaustively (covers line 302 + reject)', async () => {
    const { deps, octokit, comments } = makeDeps();
    octokit.pulls.merge = vi.fn(async () => {
      throw new Error('merge conflict');
    });

    // Set up real git conflict: both integration and po modify conf.txt differently
    const fs = require('node:fs') as typeof import('node:fs');
    const execFileSync = require('node:child_process').execFileSync;
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: process.cwd(), stdio: 'pipe' });
    // 1. Commit conf.txt='a' on issue-7/integration
    git(['checkout', '-B', 'issue-7/integration', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content a\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit a on integration']);
    git(['push', 'origin', 'issue-7/integration', '--force']);

    // 2. Commit conf.txt='b' on issue-7/po from main (so common ancestor is main)
    git(['checkout', '-B', 'issue-7/po', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content b\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit b on po']);
    git(['push', 'origin', 'issue-7/po', '--force']);

    // Make resolveConflict succeed (so it tries again and eventually fails max retries)
    deps.invokeRole = vi.fn(async () => 'resolved');

    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.merge).toHaveBeenCalledTimes(
      PoFlow.MAX_CONFLICT_RETRIES + 1,
    );
    expect(comments.join('\n')).toContain('Hết 2 lượt gỡ conflict');
    expect(comments.join('\n')).not.toContain('final-sha');
  });

  it('accept: resolveConflict fails due to Claude error (covers line 438 catch)', async () => {
    const { deps, octokit, comments } = makeDeps();
    octokit.pulls.merge = vi.fn(async () => {
      throw new Error('conflict');
    });

    // Set up real git conflict: both integration and po modify conf.txt differently
    const fs = require('node:fs') as typeof import('node:fs');
    const execFileSync = require('node:child_process').execFileSync;
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: process.cwd(), stdio: 'pipe' });
    // 1. Commit conf.txt='a' on issue-7/integration
    git(['checkout', '-B', 'issue-7/integration', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content a\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit a on integration']);
    git(['push', 'origin', 'issue-7/integration', '--force']);

    // 2. Commit conf.txt='b' on issue-7/po from main (so common ancestor is main)
    git(['checkout', '-B', 'issue-7/po', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content b\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit b on po']);
    git(['push', 'origin', 'issue-7/po', '--force']);

    deps.invokeRole = vi.fn(async () => {
      throw new Error('Claude gỡ conflict lỗi');
    });

    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('Claude gỡ conflict lỗi');
  });

  it('accept: re-gate fails after resolution (covers line 320)', async () => {
    const { deps, octokit, comments } = makeDeps();
    octokit.pulls.merge = vi.fn(async () => {
      throw new Error('conflict');
    });

    // Set up real git conflict: both integration and po modify conf.txt differently
    const fs = require('node:fs') as typeof import('node:fs');
    const execFileSync = require('node:child_process').execFileSync;
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: process.cwd(), stdio: 'pipe' });
    git(['checkout', '-B', 'issue-7/integration', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content a\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit a on integration']);
    git(['push', 'origin', 'issue-7/integration', '--force']);

    git(['checkout', '-B', 'issue-7/po', 'main']);
    fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'content b\n');
    git(['add', '.']);
    git(['commit', '-m', 'commit b on po']);
    git(['push', 'origin', 'issue-7/po', '--force']);

    deps.invokeRole = vi.fn(async () => {
      // During conflict resolution, resolve conf.txt but write a blocker into decision file in current process cwd
      const fs = require('node:fs') as typeof import('node:fs');
      fs.writeFileSync('docs/issues/issue-7/po/conf.txt', 'resolved\n');
      fs.writeFileSync(
        'docs/issues/issue-7/po/05-decision-and-questions.md',
        '# Decision\n\n<!-- po:open-blockers: 1 -->\n- blocker\n',
      );
      return 'resolved';
    });

    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('Sau khi gỡ conflict, gate fail');
  });

  it('resolveConflict: handles conflict structural (covers line 416)', async () => {
    const { deps, octokit, comments } = makeDeps();
    octokit.pulls.merge = vi.fn(async () => {
      throw new Error('conflict');
    });

    // Make git diff empty (no conflict files)
    const fs = require('node:fs') as typeof import('node:fs');
    const execFileSync = require('node:child_process').execFileSync;
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: process.cwd(), stdio: 'pipe' });
    git([
      'checkout',
      '-B',
      'sdlc/po-issue-7-conflict-probe',
      'origin/issue-7/integration',
    ]);
    // No change

    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('Conflict structural');
  });
});
