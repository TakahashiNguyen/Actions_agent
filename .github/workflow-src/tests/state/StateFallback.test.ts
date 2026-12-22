import { describe, expect, it } from 'vitest';

import type { GhApiLike } from '../../src/scripts/state/GhApiClient';
import { StateFallback } from '../../src/scripts/state/StateFallback';

const makeGh = (
  overrides: Partial<
    Pick<
      GhApiLike,
      | 'listLabels'
      | 'listPulls'
      | 'listComments'
      | 'createComment'
      | 'updateComment'
    >
  > = {},
): GhApiLike => {
  const listLabels = overrides.listLabels ?? (async () => '');
  const listPulls = overrides.listPulls ?? (async () => '[]');
  return {
    listLabels,
    listPulls,
    listComments: overrides.listComments ?? (async () => '[]'),
    createComment: overrides.createComment ?? (async () => {}),
    updateComment: overrides.updateComment ?? (async () => {}),
  };
};

describe('StateFallback', () => {
  describe('build', () => {
    it('mặc định phase intake, auto_step 1', async () => {
      const gh = makeGh();
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('intake');
      expect(state.auto_step).toBe(1);
      expect(state.solutions).toEqual([]);
    });

    it('awaiting-selection -> awaiting-selection, auto_step 8', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:awaiting-selection',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('awaiting-selection');
      expect(state.auto_step).toBe(8);
    });

    it('implementing -> implementation', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:implementing',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('implementation');
    });

    it('security-review -> security', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:security-review',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('security');
    });

    it('testing -> test', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:testing',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('test');
    });

    it('ready-for-review -> review', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:ready-for-review',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('review');
    });

    it('nhiều label, lấy label đầu tiên khớp theo thứ tự ưu tiên', async () => {
      const gh = makeGh({
        listLabels: async () => 'sdlc:testing\nsdlc:implementing',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('implementation');
    });

    it('không label nào -> intake', async () => {
      const gh = makeGh({
        listLabels: async () => '',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('intake');
    });

    it('labels có khoảng trắng và dòng trống được loại bỏ', async () => {
      const gh = makeGh({
        listLabels: async () => '  sdlc:testing  \n\nsdlc:implementing',
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.phase).toBe('implementation');
    });
  });

  describe('readSolutions', () => {
    it('trả mảng solutions từ listPulls JSON hợp lệ', async () => {
      const gh = makeGh({
        listPulls: async () =>
          JSON.stringify([
            {
              id: 3,
              branch: 'feature/a',
              status: 'open',
              gate: 'pending',
              rounds: 0,
            },
            {
              id: 4,
              branch: 'feature/b',
              status: 'open',
              gate: 'pending',
              rounds: 0,
            },
          ]),
      });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.solutions).toEqual([
        {
          id: 3,
          branch: 'feature/a',
          pr: 3,
          status: 'open',
          gate: 'pending',
          rounds: 0,
        },
        {
          id: 4,
          branch: 'feature/b',
          pr: 4,
          status: 'open',
          gate: 'pending',
          rounds: 0,
        },
      ]);
    });

    it('JSON không hợp lệ -> mảng rỗng', async () => {
      const gh = makeGh({ listPulls: async () => 'not json' });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.solutions).toEqual([]);
    });

    it('JSON không phải mảng -> mảng rỗng', async () => {
      const gh = makeGh({ listPulls: async () => '{"not":"array"}' });
      const fb = new StateFallback(gh);
      const state = await fb.build('owner/repo', 1);
      expect(state.solutions).toEqual([]);
    });
  });
});
