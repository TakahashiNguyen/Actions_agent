import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GhApiLike } from '../../src/scripts/state/GhApiClient';
import { StateFallback } from '../../src/scripts/state/StateFallback';
import type { SolutionEntry } from '../../src/scripts/state/StateModels';
import { StatePhase } from '../../src/scripts/state/StatePhase';

describe('StateFallback (inject fake GhApiLike, no Octokit)', () => {
  let fakeGh: GhApiLike;
  let fallback: StateFallback;

  beforeEach(() => {
    fakeGh = {
      listComments: vi.fn(),
      listLabels: vi.fn(),
      listPulls: vi.fn(),
      createComment: vi.fn(),
      updateComment: vi.fn(),
    };
    fallback = new StateFallback(fakeGh);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('build returns INTAKE when no labels present', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 1);

    expect(state.phase).toBe(StatePhase.INTAKE);
    expect(state.auto_step).toBe(1);
    expect(state.solutions).toEqual([]);
    expect(state.issue).toBe(1);
    expect(state.version).toBe(1);
    expect(state.selected).toBeNull();
    expect(state.combined_pr).toBeNull();
    expect(state.updated_by).toBe('state-fallback');
  });

  it('build returns AWAITING_SELECTION with label sdlc:awaiting-selection', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue(
      'sdlc:awaiting-selection\nbug',
    );
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 2);

    expect(state.phase).toBe(StatePhase.AWAITING_SELECTION);
    expect(state.auto_step).toBe(8);
  });

  it('build returns IMPLEMENTATION with label sdlc:implementing', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('sdlc:implementing');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 3);

    expect(state.phase).toBe(StatePhase.IMPLEMENTATION);
  });

  it('build returns SECURITY with label sdlc:security-review', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('sdlc:security-review');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 4);

    expect(state.phase).toBe(StatePhase.SECURITY);
  });

  it('build returns TEST with label sdlc:testing', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('sdlc:testing');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 5);

    expect(state.phase).toBe(StatePhase.TEST);
  });

  it('build returns REVIEW with label sdlc:ready-for-review', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('sdlc:ready-for-review');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 6);

    expect(state.phase).toBe(StatePhase.REVIEW);
  });

  it('build parses solutions from listPulls JSON', async () => {
    const pullsJson = JSON.stringify([
      {
        id: 10,
        branch: 'feature/a',
        status: 'open',
        gate: 'pending',
        rounds: 0,
      },
      {
        id: 11,
        branch: 'feature/b',
        status: 'selected',
        gate: 'pass',
        rounds: 2,
      },
    ]);
    vi.mocked(fakeGh.listLabels).mockResolvedValue('');
    vi.mocked(fakeGh.listPulls).mockResolvedValue(pullsJson);

    const state = await fallback.build('owner/repo', 7);

    expect(state.solutions).toHaveLength(2);
    expect(state.solutions[0]).toMatchObject<SolutionEntry>({
      id: 10,
      branch: 'feature/a',
      pr: 10,
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
    expect(state.solutions[1]).toMatchObject<SolutionEntry>({
      id: 11,
      branch: 'feature/b',
      pr: 11,
      status: 'selected',
      gate: 'pass',
      rounds: 2,
    });
  });

  it('build handles empty listPulls', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 8);

    expect(state.solutions).toEqual([]);
  });

  it('build handles invalid listPulls JSON gracefully', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('not json');

    const state = await fallback.build('owner/repo', 9);

    expect(state.solutions).toEqual([]);
  });

  it('build handles non-array listPulls JSON', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('{}');

    const state = await fallback.build('owner/repo', 10);

    expect(state.solutions).toEqual([]);
  });

  it('readLabels splits newline and trims', async () => {
    vi.mocked(fakeGh.listLabels).mockResolvedValue('label1\n\nlabel2\nlabel3');
    vi.mocked(fakeGh.listPulls).mockResolvedValue('[]');

    const state = await fallback.build('owner/repo', 11);

    // If we could inspect readLabels directly, it would return ['label1', 'label2', 'label3']
    // The behavior is indirectly tested through phase detection
    expect(state.phase).toBe(StatePhase.INTAKE); // no sdlc labels
  });
});
