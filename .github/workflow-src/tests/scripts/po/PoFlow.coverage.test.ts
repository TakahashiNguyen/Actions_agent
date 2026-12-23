import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-cov-'));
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

describe('PoFlow coverage (Q3–Q8 branches)', () => {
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

  it('plantUmlJar: empty env -> empty string', async () => {
    vi.unstubAllEnvs();
    delete process.env.PLANTUML_JAR;
    expect(PoFlow.plantUmlJar()).toBe('');
  });

  it('plantUmlJar: file not exists -> empty string', async () => {
    vi.unstubAllEnvs();
    process.env.PLANTUML_JAR = '/nonexistent/plantuml.jar';
    expect(PoFlow.plantUmlJar()).toBe('');
  });

  it('plantUmlJar: file exists -> returns path', async () => {
    vi.unstubAllEnvs();
    const file = mkdtempSync(path.join(os.tmpdir(), 'jar-')) + '/plantuml.jar';
    writeFileSync(file, 'jar');
    process.env.PLANTUML_JAR = file;
    expect(PoFlow.plantUmlJar()).toBe(file);
    rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it('feedback: hasLabel uses listLabelsOnIssue (accepted label locks)', async () => {
    const { deps, comments } = makeDeps({
      labels: ['sdlc:intake', 'po:accepted'],
    });
    await PoFlow.runWithDeps(deps, {
      ...baseInput,
      body: '/po thêm dark mode',
    });
    expect(deps.invokeRole).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('chốt');
  });

  it('feedback: listDocFiles on non-existent dir returns empty', async () => {
    const { deps, comments } = makeDeps({
      labels: ['sdlc:intake', 'po:waiting-for-feedback'],
    });
    const fs = require('node:fs') as typeof import('node:fs');
    fs.rmSync('docs/issues/issue-7/po', { recursive: true, force: true });
    await PoFlow.runWithDeps(deps, {
      ...baseInput,
      body: '/po thêm dark mode',
    });
    expect(deps.invokeRole).toHaveBeenCalled();
    expect(comments.join('\n')).toContain('PO');
  });

  it('accept: gate fails on missing decision file -> comment error', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    const fs = require('node:fs') as typeof import('node:fs');
    fs.unlinkSync('docs/issues/issue-7/po/05-decision-and-questions.md');
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on malformed marker -> comment error', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    writeDocs(
      'docs/issues/issue-7/po',
      '# Decision\n\n<!-- po:open-blockers: bad -->\n',
    );
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on marker count > 0 -> comment error', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    writeDocs(
      'docs/issues/issue-7/po',
      '# Decision\n\n<!-- po:open-blockers: 1 -->\n- blocker: need info\n',
    );
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept: gate fails on PlantUML error -> comment error', async () => {
    const { deps, comments } = makeDeps({ labels: [] });
    validated.mockResolvedValue({ ok: false, errors: ['syntax error'] });
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(comments.join('\n')).toContain('PlantUML validator chặn merge');
  });

  it('accept: gate passes -> squash merge', async () => {
    const { deps, octokit, comments } = makeDeps({ labels: [] });
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).toHaveBeenCalledTimes(1);
    expect(octokit.pulls.merge).toHaveBeenCalledWith(
      expect.objectContaining({ merge_method: 'squash', pull_number: 42 }),
    );
    expect(comments.join('\n')).toContain('squash-sha-1');
  });
});
