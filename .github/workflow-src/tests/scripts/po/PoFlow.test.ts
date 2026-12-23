import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CliCommands } from '../../../src/cli/CliCommands';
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

type FakeOctokitLike = FakeOctokit & PoFlowDeps['Octokit'];

function makeOctokitLike(octokit: FakeOctokitLike): PoFlowDeps['Octokit'] {
  return octokit;
}

function makeDeps(
  opts: {
    labels?: string[];
    merge?: 'ok' | 'always-fail';
  } = {},
): { deps: PoFlowDeps; octokit: FakeOctokitLike; comments: string[] } {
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
  const fake: FakeOctokitLike = { ...octokit, rest: octokit };
  const deps: PoFlowDeps = {
    Octokit: makeOctokitLike(fake),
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

const docs = 'docs/issues/issue-7/po';

const marker = '<!-- po:open-blockers: 0 -->';

let tempDir = '';
const originalCwd = process.cwd();

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

/** Origin bare chứa nhánh integration/po + file docs, như repo thật. */
function setupGitRepos(): void {
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'po-test-'));
  const work = path.join(tempDir, 'work');
  const bare = path.join(tempDir, 'origin.git');
  mkdirSync(work, { recursive: true });
  git(work, 'init', '-q');
  git(work, 'init', '-q', '--bare', bare);
  git(work, 'config', 'user.name', 'test');
  git(work, 'config', 'user.email', 'test@example.com');
  git(work, 'checkout', '-q', '-b', 'main');
  const file = path.join(work, docs, '05-decision-and-questions.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '# Decision\n\n<!-- po:open-blockers: 0 -->\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'init');
  git(work, 'branch', 'issue-7/po');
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

function writeDocs(content: string): void {
  const file = path.join(docs, '05-decision-and-questions.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe('PoFlow (quyết định Q3–Q8, deps giả lập)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
    validated.mockResolvedValue({ ok: true, errors: [] });
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    setupGitRepos();
    process.chdir(path.join(tempDir, 'work'));
    process.chdir(path.join(tempDir, 'work'));
    const file = path.join(docs, '05-decision-and-questions.md');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `# Decision\n\n${marker}\n`);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(tempDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('không có /po (không accept) -> bỏ qua, không comment', async () => {
    const { deps, comments, octokit } = makeDeps();
    await PoFlow.runWithDeps(deps, { ...baseInput, body: 'văn bản thường' });
    expect(comments).toHaveLength(0);
    expect(octokit.pulls.create).not.toHaveBeenCalled();
  });

  it('gõ /po accept với actor KHÔNG write -> từ chối, không merge', async () => {
    const { deps, comments, octokit } = makeDeps({ labels: [] });
    deps.isWriteUser = vi.fn(async () => false);
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(octokit.pulls.merge).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('Từ chối');
  });

  it('accept fail gate: thiếu marker BLOCKER -> không merge, báo lỗi', async () => {
    const { deps, comments, octokit } = makeDeps({ labels: [] });
    writeDocs('# Decision\n\nKhông có marker.\n');
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(octokit.pulls.merge).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept fail gate: còn BLOCKER -> không merge', async () => {
    const { deps, comments, octokit } = makeDeps({ labels: [] });
    writeDocs(
      '# Decision\n\n<!-- po:open-blockers: 1 -->\n- BLOCKER: cần xác nhận thêm\n',
    );
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('bị chặn');
  });

  it('accept fail gate: .puml sai -> không merge', async () => {
    const { deps, comments, octokit } = makeDeps({ labels: [] });
    validated.mockResolvedValue({ ok: false, errors: ['syntax error'] });
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('PlantUML validator chặn merge');
  });

  it('feedback round (không accept) không tạo PR merge', async () => {
    const { deps, octokit, comments } = makeDeps({
      labels: ['sdlc:intake', 'po:waiting-for-feedback'],
    });
    await PoFlow.runWithDeps(deps, {
      ...baseInput,
      body: '/po thêm dark mode',
    });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(octokit.pulls.merge).not.toHaveBeenCalled();
    expect(deps.invokeRole).toHaveBeenCalled();
    expect(comments.join('\n')).toContain('PO');
  });

  it('feedback sau khi accepted (label) -> khóa, không invokeRole, không commit', async () => {
    const { deps, octokit, comments } = makeDeps({
      labels: ['sdlc:intake', 'po:accepted'],
    });
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po sửa thêm' });
    expect(octokit.pulls.create).not.toHaveBeenCalled();
    expect(deps.invokeRole).not.toHaveBeenCalled();
    expect(comments.join('\n')).toContain('chốt');
  });

  it('accept gate pass -> squash merge + gắn po:accepted + comment SHA', async () => {
    const { deps, octokit, comments } = makeDeps({ labels: [] });
    octokit.pulls.merge = vi.fn(async () => ({
      data: { sha: 'squash-sha-ok' },
    }));
    octokit.rest.pulls.merge = octokit.pulls.merge;
    await PoFlow.runWithDeps(deps, { ...baseInput, body: '/po accept' });
    expect(octokit.pulls.create).toHaveBeenCalledTimes(1);
    expect(octokit.pulls.merge).toHaveBeenCalledWith(
      expect.objectContaining({ merge_method: 'squash', pull_number: 42 }),
    );
    expect(octokit.issues.addLabels).toHaveBeenCalledWith(
      expect.objectContaining({ labels: ['po:accepted'] }),
    );
    expect(comments.join('\n')).toContain('squash-sha-ok');
    expect(deps.stateSave).toHaveBeenCalled();
    expect(validated).toHaveBeenCalled();
  });
});

it('feedbackRound: blocks /po when issue lacks sdlc:intake label', async () => {
  const { deps, comments } = makeDeps({ labels: [] }); // no sdlc:intake
  await PoFlow.runWithDeps(deps, {
    issue: 7,
    body: '/po feedback',
    actor: 'someone',
    defaultBranch: 'main',
  });
  expect(deps.invokeRole).not.toHaveBeenCalled();
  expect(comments.join('\n')).toContain('chưa có label `sdlc:intake`');
});

describe('PoFlow.toOctokitLike (adapter contract, không mock validator)', () => {
  it('binds bound methods from a CliCommands octokit and delegates inputs', async () => {
    const create = vi.fn(async () => ({ data: { number: 1 } }));
    const merge = vi.fn(async () => ({ data: { sha: 'abc' } }));
    const listLabels = vi.fn(async () => ({ data: [] }));
    const add = vi.fn(async () => ({ data: [] }));
    const remove = vi.fn(async () => ({ data: [] }));
    const comment = vi.fn(async () => ({ data: [] }));
    const listComments = vi.fn(async () => ({ data: [] }));
    const base: CliCommands['octokit'] = {
      pulls: { create, merge },
      issues: {
        listLabelsOnIssue: listLabels,
        addLabels: add,
        removeLabel: remove,
        createComment: comment,
        listComments: listComments,
      },
    };
    const adapted = PoFlow.toOctokitLike({ rest: base });

    await adapted.rest.pulls.create({
      owner: 'o',
      repo: 'r',
      head: 'h',
      base: 'b',
      title: 't',
      body: 'b',
    });
    expect(create).toHaveBeenCalledWith({
      owner: 'o',
      repo: 'r',
      head: 'h',
      base: 'b',
      title: 't',
      body: 'b',
    });
    await adapted.rest.pulls.merge({ pull_number: 1 });
    expect(merge).toHaveBeenCalledWith({ pull_number: 1 });
    expect(typeof adapted.rest.issues.listLabelsOnIssue).toBe('function');
    expect(typeof adapted.rest.issues.addLabels).toBe('function');
    expect(typeof adapted.rest.issues.removeLabel).toBe('function');
    expect(typeof adapted.rest.issues.createComment).toBe('function');
    expect(typeof adapted.rest.issues.listComments).toBe('function');
  });
});
