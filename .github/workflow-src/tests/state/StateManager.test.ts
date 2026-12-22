import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GhApiLike } from '../../src/scripts/state/GhApiClient';
import { StateManager } from '../../src/scripts/state/StateManager';
import type { StateProps } from '../../src/scripts/state/StateModels';
import { StatePhase } from '../../src/scripts/state/StatePhase';

interface GhComment {
  id?: number;
  user?: { login?: string };
  body?: string;
}

const BOT_LOGIN = 'github-actions[bot]';
const MARKER = '<!-- sdlc-state:';

describe('StateManager (inject fake GhApiLike, no Octokit)', () => {
  let fakeGh: GhApiLike;
  let manager: StateManager;

  beforeEach(() => {
    fakeGh = {
      listComments: vi.fn(),
      listLabels: vi.fn(),
      listPulls: vi.fn(),
      createComment: vi.fn(),
      updateComment: vi.fn(),
    };
    manager = new StateManager(fakeGh);
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('SDLC_ISSUE_NUMBER', '1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('stateCommentId', () => {
    it('returns empty string when listComments throws', async () => {
      vi.mocked(fakeGh.listComments).mockRejectedValue(new Error('API error'));

      const id = await manager.stateCommentId();

      expect(id).toBe('');
    });

    it('returns comment ID when state comment exists', async () => {
      const comments: GhComment[] = [
        { id: 1, user: { login: 'other' }, body: 'regular' },
        {
          id: 2,
          user: { login: BOT_LOGIN },
          body: `${MARKER}{"version":1}-->`,
        },
        { id: 3, user: { login: BOT_LOGIN }, body: 'no marker' },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );

      const id = await manager.stateCommentId();

      expect(id).toBe('2');
    });

    it('returns the NEWEST state comment ID when several bot comments have markers', async () => {
      const comments: GhComment[] = [
        {
          id: 10,
          user: { login: BOT_LOGIN },
          body: `${MARKER}{"version":1}-->`,
        },
        { id: 11, user: { login: 'other' }, body: 'user comment' },
        {
          id: 12,
          user: { login: BOT_LOGIN },
          body: `${MARKER}{"version":2}-->`,
        },
        { id: 13, user: { login: BOT_LOGIN }, body: 'no marker' },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );

      const id = await manager.stateCommentId();

      expect(id).toBe('12');
    });

    it('returns empty string when no state comment exists', async () => {
      const comments: GhComment[] = [
        { id: 1, user: { login: 'other' }, body: 'regular' },
        { id: 3, user: { login: BOT_LOGIN }, body: 'no marker' },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );

      const id = await manager.stateCommentId();

      expect(id).toBe('');
    });

    it('returns empty string when comments array is empty', async () => {
      vi.mocked(fakeGh.listComments).mockResolvedValue('[]');

      const id = await manager.stateCommentId();

      expect(id).toBe('');
    });
  });

  describe('stateLoad', () => {
    it('throws when listComments throws', async () => {
      vi.mocked(fakeGh.listComments).mockRejectedValue(new Error('API error'));

      await expect(manager.stateLoad()).rejects.toThrow(
        'không liệt kê được comment',
      );
    });

    it('uses fallback when no state comment exists', async () => {
      vi.mocked(fakeGh.listComments).mockResolvedValue('[]');
      vi.mocked(fakeGh.listLabels).mockResolvedValue('');
      vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

      const state = await manager.stateLoad();

      expect(state.phase).toBe(StatePhase.INTAKE);
      expect(state.updated_by).toBe('state-fallback');
    });

    it('uses fallback when comment has no marker', async () => {
      const comments: GhComment[] = [
        { id: 1, user: { login: BOT_LOGIN }, body: 'no marker here' },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.listLabels).mockResolvedValue('sdlc:implementing');
      vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

      const state = await manager.stateLoad();

      expect(state.phase).toBe(StatePhase.IMPLEMENTATION);
      expect(state.updated_by).toBe('state-fallback');
    });

    it('uses fallback when marker JSON is null', async () => {
      const comments: GhComment[] = [
        { id: 1, user: { login: BOT_LOGIN }, body: `${MARKER}-->` },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.listLabels).mockResolvedValue('');
      vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

      const state = await manager.stateLoad();

      expect(state.updated_by).toBe('state-fallback');
    });

    it('uses fallback when marker JSON is invalid', async () => {
      const comments: GhComment[] = [
        { id: 1, user: { login: BOT_LOGIN }, body: `${MARKER}{invalid}-->` },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.listLabels).mockResolvedValue('');
      vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

      const state = await manager.stateLoad();

      expect(state.updated_by).toBe('state-fallback');
    });

    it('uses fallback when parsed JSON fails schema validation', async () => {
      const comments: GhComment[] = [
        {
          id: 1,
          user: { login: BOT_LOGIN },
          body: `${MARKER}{"version":999}-->`,
        },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.listLabels).mockResolvedValue('');
      vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

      const state = await manager.stateLoad();

      expect(state.updated_by).toBe('state-fallback');
    });

    it('returns parsed state when valid marker exists', async () => {
      const validState: StateProps = {
        version: 1,
        issue: 1,
        phase: StatePhase.DESIGN,
        auto_step: 5,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      };
      const comments: GhComment[] = [
        {
          id: 1,
          user: { login: BOT_LOGIN },
          body: `${MARKER}${JSON.stringify(validState)}-->`,
        },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );

      const state = await manager.stateLoad();

      expect(state.phase).toBe(StatePhase.DESIGN);
      expect(state.auto_step).toBe(5);
      expect(state.updated_by).toBe('test');
    });
  });

  describe('stateSave', () => {
    it('throws when input is not valid JSON and not a file path', async () => {
      // 'not json' is not a file and doesn't start with '{'
      await expect(manager.stateSave('not json')).rejects.toThrow(
        'không tìm thấy file state',
      );
    });

    it('throws when JSON fails schema validation', async () => {
      await expect(manager.stateSave('{"version":999}')).rejects.toThrow(
        'không khớp schema SDLC',
      );
    });

    it('creates new comment when no state comment exists', async () => {
      vi.mocked(fakeGh.listComments).mockResolvedValue('[]');
      vi.mocked(fakeGh.createComment).mockResolvedValue(undefined);

      const validState = JSON.stringify({
        version: 1,
        issue: 1,
        phase: 'intake',
        auto_step: 1,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      });

      await manager.stateSave(validState);

      expect(fakeGh.createComment).toHaveBeenCalledWith(
        'owner/repo',
        1,
        `<!-- sdlc-state:${validState}-->`,
      );
    });

    it('updates existing comment when state comment exists', async () => {
      const existingState = JSON.stringify({
        version: 1,
        issue: 1,
        phase: 'intake',
        auto_step: 1,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      });
      const comments: GhComment[] = [
        {
          id: 42,
          user: { login: BOT_LOGIN },
          body: `old text\n${MARKER}${existingState}-->\nmore`,
        },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.updateComment).mockResolvedValue(undefined);

      const newState = JSON.stringify({
        version: 1,
        issue: 1,
        phase: 'design',
        auto_step: 5,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      });

      await manager.stateSave(newState);

      expect(fakeGh.updateComment).toHaveBeenCalledWith(
        'owner/repo',
        42,
        expect.stringContaining('<!-- sdlc-state:'),
      );
      expect(fakeGh.updateComment).toHaveBeenCalledWith(
        'owner/repo',
        42,
        expect.stringContaining('"phase":"design"'),
      );
      expect(fakeGh.createComment).not.toHaveBeenCalled();
    });

    it('throws when file path does not exist', async () => {
      vi.mocked(fakeGh.listComments).mockResolvedValue('[]');
      vi.mocked(fakeGh.createComment).mockResolvedValue(undefined);

      await expect(manager.stateSave('/nonexistent/path.json')).rejects.toThrow(
        'không tìm thấy file state',
      );
    });
  });

  describe('postWithState', () => {
    it('throws when listComments throws', async () => {
      vi.mocked(fakeGh.listComments).mockRejectedValue(new Error('API error'));

      await expect(manager.postWithState('output', {})).rejects.toThrow(
        'không liệt kê được comment',
      );
    });

    it('creates new comment when no state comment exists', async () => {
      vi.mocked(fakeGh.listComments).mockResolvedValue('[]');
      vi.mocked(fakeGh.createComment).mockResolvedValue(undefined);

      const state: StateProps = {
        version: 1,
        issue: 1,
        phase: StatePhase.INTAKE,
        auto_step: 1,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      };

      await manager.postWithState('task output', state);

      expect(fakeGh.createComment).toHaveBeenCalledWith(
        'owner/repo',
        1,
        expect.stringContaining('task output'),
      );
      expect(fakeGh.createComment).toHaveBeenCalledWith(
        'owner/repo',
        1,
        expect.stringContaining('<!-- sdlc-state:'),
      );
    });

    it('updates existing comment when state comment exists', async () => {
      const comments: GhComment[] = [
        {
          id: 99,
          user: { login: BOT_LOGIN },
          body: 'old output\n<!-- sdlc-state:{"version":1}-->',
        },
      ];
      vi.mocked(fakeGh.listComments).mockResolvedValue(
        JSON.stringify(comments),
      );
      vi.mocked(fakeGh.updateComment).mockResolvedValue(undefined);

      const state: StateProps = {
        version: 1,
        issue: 1,
        phase: StatePhase.DESIGN,
        auto_step: 5,
        solutions: [],
        selected: null,
        combined_pr: null,
        remediation: {},
        updated_at: new Date().toISOString(),
        updated_by: 'test',
      };

      await manager.postWithState('new output', state);

      expect(fakeGh.updateComment).toHaveBeenCalledWith(
        'owner/repo',
        99,
        expect.stringContaining('new output'),
      );
      expect(fakeGh.updateComment).toHaveBeenCalledWith(
        'owner/repo',
        99,
        expect.stringContaining('<!-- sdlc-state:'),
      );
      expect(fakeGh.createComment).not.toHaveBeenCalled();
    });
  });
});
