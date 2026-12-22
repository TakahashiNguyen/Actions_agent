import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GhApiLike } from '../../src/scripts/state/GhApiClient';
import { StateManager } from '../../src/scripts/state/StateManager';
import type { StateProps } from '../../src/scripts/state/StateModels';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    existsSync: vi.fn(() => false),
    readFileSync: vi.fn(() => ''),
  };
});

const MARKER = '<!-- sdlc-state:';

const validState: StateProps = {
  version: 1,
  issue: 1,
  phase: 'intake',
  auto_step: 1,
  solutions: [],
  selected: null,
  combined_pr: null,
  remediation: {},
  updated_at: '2026-01-01T00:00:00.000Z',
  updated_by: 'test',
};

const validStateJson = JSON.stringify(validState);

const makeGh = (
  overrides: {
    listCommentsReturn?: string;
    createComment?: ReturnType<typeof vi.fn>;
    updateComment?: ReturnType<typeof vi.fn>;
  } = {},
): GhApiLike => {
  return {
    listComments: vi.fn(async () => overrides.listCommentsReturn ?? '[]'),
    listLabels: vi.fn(async () => ''),
    listPulls: vi.fn(async () => '[]'),
    createComment: overrides.createComment ?? vi.fn(async () => {}),
    updateComment: overrides.updateComment ?? vi.fn(async () => {}),
    prHeadRepo: vi.fn(async () => ''),
  } as unknown as GhApiLike;
};

const envBackup = { ...process.env };

beforeEach(() => {
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.SDLC_ISSUE_NUMBER = '1';
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  vi.mocked(existsSync).mockReturnValue(false);
  vi.mocked(readFileSync).mockReturnValue('');
});

afterEach(() => {
  process.env = { ...envBackup };
  vi.restoreAllMocks();
});

const makeManager = (gh?: GhApiLike) => new StateManager(gh);

describe('StateManager.requireEnv', () => {
  it('ném lỗi khi thiếu GITHUB_REPOSITORY', async () => {
    delete process.env.GITHUB_REPOSITORY;
    const m = makeManager(makeGh());
    await expect(m.stateLoad(1)).rejects.toThrow('GITHUB_REPOSITORY bắt buộc');
  });

  it('ném lỗi khi thiếu SDLC_ISSUE_NUMBER', async () => {
    delete process.env.SDLC_ISSUE_NUMBER;
    const m = makeManager(makeGh());
    await expect(m.stateLoad()).rejects.toThrow(
      'SDLC_ISSUE_NUMBER (issue chưa có state comment) bắt buộc',
    );
  });

  it('ném lỗi khi SDLC_ISSUE_NUMBER không phải số nguyên dương', async () => {
    process.env.SDLC_ISSUE_NUMBER = 'abc';
    const m = makeManager(makeGh());
    await expect(m.stateLoad()).rejects.toThrow(
      'SDLC_ISSUE_NUMBER phải là số nguyên dương',
    );
  });
});

describe('StateManager.stateCommentId', () => {
  it('trả cid của bot comment chứa marker cuối cùng', async () => {
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        { id: 1, user: { login: 'other' }, body: 'x' },
        {
          id: 2,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}{}-->`,
        },
        { id: 3, user: { login: 'github-actions[bot]' }, body: 'không marker' },
      ]),
    });
    const m = makeManager(gh);
    const cid = await m.stateCommentId(1);
    expect(cid).toBe('2');
  });

  it('trả rỗng khi không có comment bot chứa marker', async () => {
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        { id: 1, user: { login: 'other' }, body: 'x' },
      ]),
    });
    const m = makeManager(gh);
    expect(await m.stateCommentId(1)).toBe('');
  });

  it('trả rỗng khi listComments ném lỗi', async () => {
    const gh = makeGh({
      listCommentsReturn: undefined,
    });
    vi.mocked(gh.listComments).mockRejectedValueOnce(new Error(' boom'));
    const m = makeManager(gh);
    expect(await m.stateCommentId(1)).toBe('');
  });
});

describe('StateManager.stateLoad', () => {
  it('dùng fallback khi không có comment', async () => {
    const gh = makeGh({ listCommentsReturn: '[]' });
    const m = makeManager(gh);
    const state = await m.stateLoad();
    expect(state.updated_by).toBe('state-fallback');
  });

  it('dùng fallback khi comment có marker nhưng JSON lỗi', async () => {
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        {
          id: 1,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}not-json-->`,
        },
      ]),
    });
    const m = makeManager(gh);
    const state = await m.stateLoad();
    expect(state.updated_by).toBe('state-fallback');
  });

  it('dùng fallback khi schema không khớp và ghi stderr warning', async () => {
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        {
          id: 1,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}{"version":0}-->`,
        },
      ]),
    });
    const m = makeManager(gh);
    const state = await m.stateLoad();
    expect(state.updated_by).toBe('state-fallback');
    const writes = vi
      .mocked(process.stderr.write)
      .mock.calls.map(args => args[0]);
    expect(writes.join('')).toContain('không khớp schema SDLC');
  });

  it('trả dữ liệu state khi marker + JSON + schema hợp lệ', async () => {
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        {
          id: 1,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}${validStateJson}-->`,
        },
      ]),
    });
    const m = makeManager(gh);
    const state = await m.stateLoad();
    expect(state.version).toBe(1);
    expect(state.updated_by).toBe('test');
  });
});

describe('StateManager.stateSave', () => {
  it('ném lỗi khi JSON input không hợp lệ', async () => {
    const gh = makeGh();
    const m = makeManager(gh);
    await expect(m.stateSave('{not json}')).rejects.toThrow(
      'JSON không hợp lệ, từ chối ghi state',
    );
  });

  it('ném lỗi khi JSON không khớp schema', async () => {
    const gh = makeGh();
    const m = makeManager(gh);
    await expect(m.stateSave(JSON.stringify({ version: 0 }))).rejects.toThrow(
      'không khớp schema SDLC, từ chối ghi',
    );
  });

  it('gọi updateComment khi đã có cid', async () => {
    const updateComment = vi.fn(async () => {});
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        {
          id: 5,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}{}-->`,
        },
      ]),
      updateComment,
    });
    const m = makeManager(gh);
    await m.stateSave(validStateJson);
    expect(updateComment).toHaveBeenCalledTimes(1);
  });

  it('gọi createComment khi chưa có cid', async () => {
    const createComment = vi.fn(async () => {});
    const gh = makeGh({
      listCommentsReturn: '[]',
      createComment,
    });
    const m = makeManager(gh);
    await m.stateSave(validStateJson);
    expect(createComment).toHaveBeenCalledTimes(1);
  });

  it('đọc từ file path khi input là file tồn tại', async () => {
    const createComment = vi.fn(async () => {});
    const gh = makeGh({
      listCommentsReturn: '[]',
      createComment,
    });
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(validStateJson);
    const m = makeManager(gh);
    await m.stateSave('/path/to/state.json');
    expect(readFileSync).toHaveBeenCalledWith('/path/to/state.json', 'utf8');
    expect(createComment).toHaveBeenCalledTimes(1);
  });
});

describe('StateManager.postWithState', () => {
  it('gọi updateComment khi đã có cid', async () => {
    const updateComment = vi.fn(async () => {});
    const gh = makeGh({
      listCommentsReturn: JSON.stringify([
        {
          id: 7,
          user: { login: 'github-actions[bot]' },
          body: `${MARKER}{}-->`,
        },
      ]),
      updateComment,
    });
    const m = makeManager(gh);
    await m.postWithState('output', validState);
    expect(updateComment).toHaveBeenCalledTimes(1);
  });

  it('gọi createComment khi chưa có cid', async () => {
    const createComment = vi.fn(async () => {});
    const gh = makeGh({
      listCommentsReturn: '[]',
      createComment,
    });
    const m = makeManager(gh);
    await m.postWithState('output', validState);
    expect(createComment).toHaveBeenCalledTimes(1);
  });
});
