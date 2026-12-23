import * as assert from 'node:assert';

import type { GhApiLike } from './GhApiClient';
import { StateFallback } from './StateFallback';
import { StateManager } from './StateManager';
import { StateMarkerParser } from './StateMarkerParser';
import type { StateProps } from './StateModels';
import { StatePhase } from './StatePhase';
import { StateSchema } from './StateSchema';
import { StateSchemaValidator } from './StateSchemaValidator';

process.env.SDLC_ISSUE_NUMBER = '7';
process.env.GITHUB_REPOSITORY = 'owner/repo';

export class StateSelfCheck {
  // Mock GhApiLike thuần (không chạy Octokit thật)
  static mockGh(labels: string, pulls: string, comments: string): GhApiLike {
    return {
      listComments: async () => comments,
      listLabels: async () => labels,
      listPulls: async () => pulls,
      createComment: async () => {},
      updateComment: async () => {},
    };
  }

  static async main(): Promise<void> {
    const validator = new StateSchemaValidator();

    const validState: StateProps = {
      version: 1,
      issue: 7,
      phase: StatePhase.INTAKE,
      auto_step: 1,
      solutions: [],
      selected: null,
      combined_pr: null,
      remediation: {},
      updated_at: new Date().toISOString(),
      updated_by: 'self-check',
    };
    assert.ok(
      validator.isValid(validState),
      'schema should accept a valid state',
    );
    assert.ok(
      !validator.isValid({ version: 1 }),
      'schema should reject incomplete state',
    );
    assert.ok(StateSchema.safeParse(validState).success);

    // marker parse
    const parser = new StateMarkerParser();
    const body = 'intro\n<!-- sdlc-state:{"version":1,"issue":7}-->\noutro';
    assert.strictEqual(parser.extractJson(body), '{"version":1,"issue":7}');
    assert.strictEqual(parser.extractJson('no marker here'), null);
    const swapped = parser.swapMarker(body, '{"version":2}');
    assert.ok(
      swapped.includes('<!-- sdlc-state:{"version":2}-->'),
      'swap replaces marker',
    );
    assert.ok(!swapped.includes('{"version":1}'), 'old marker is gone');
    assert.throws(
      () => parser.swapMarker('no marker', 'x'),
      'swap without marker throws',
    );

    // fallback from labels + PRs
    const MARKER_STATE =
      '{"version":1,"issue":7,"phase":"intake","auto_step":1,"solutions":[],"selected":null,"combined_pr":null,"remediation":{},"updated_at":"2026-01-01T00:00:00Z","updated_by":"bot"}';
    const ghFb = StateSelfCheck.mockGh(
      'sdlc:implementing\nsdlc:testing\n',
      '[{"id":3,"branch":"sdlc/x","status":"open","gate":"pending","rounds":0}]',
      '[]',
    );
    const fb = new StateFallback(ghFb);
    const fallbackState = await fb.build('owner/repo', 7);
    assert.strictEqual(fallbackState.phase, StatePhase.IMPLEMENTATION);
    assert.strictEqual(fallbackState.issue, 7);
    assert.strictEqual(fallbackState.auto_step, 1);
    assert.strictEqual(fallbackState.solutions.length, 1);
    assert.strictEqual(fallbackState.solutions[0].branch, 'sdlc/x');
    assert.strictEqual(fallbackState.updated_by, 'state-fallback');

    // StateManager.stateLoad with a valid marker comment -> returns it
    const mgr = new StateManager(
      StateSelfCheck.mockGh(
        '',
        '[]',
        JSON.stringify([
          {
            id: 91,
            user: { login: 'github-actions[bot]' },
            body: `<!-- sdlc-state:${MARKER_STATE} -->`,
          },
        ]),
      ),
    );
    const loaded = await mgr.stateLoad();
    assert.strictEqual(loaded.issue, 7);
    assert.strictEqual(loaded.phase, StatePhase.INTAKE);
    assert.strictEqual(await mgr.stateCommentId(), '91');

    // StateManager.stateLoad with no marker -> fallback
    const mgr2 = new StateManager(
      StateSelfCheck.mockGh(
        'sdlc:testing',
        '[]',
        JSON.stringify([
          {
            id: 92,
            user: { login: 'github-actions[bot]' },
            body: 'plain comment',
          },
        ]),
      ),
    );
    const fbState2 = await mgr2.stateLoad();
    assert.strictEqual(fbState2.phase, StatePhase.TEST);
    assert.strictEqual(fbState2.updated_by, 'state-fallback');

    console.log('OK');
  }
}

StateSelfCheck.main()
  .then(() => undefined)
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
