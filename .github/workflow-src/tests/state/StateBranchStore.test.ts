import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mock } from '@octokit/fixtures';
import { StateBranchStore } from '../../src/scripts/state/StateBranchStore';

describe('StateBranchStore (mock Git Data API via @octokit/fixtures + nock)', () => {
  let store: StateBranchStore;

  beforeEach(() => {
    store = new StateBranchStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('branchName returns correct format', () => {
    expect(store.branchName(42)).toBe('issue/42');
    expect(store.branchName(1)).toBe('issue/1');
  });

  it('writeState throws on invalid repository format', async () => {
    const stateJson = JSON.stringify({ version: 1, issue: 1 });
    await expect(store.writeState('invalid', 1, stateJson)).rejects.toThrow('repository không hợp lệ');
    await expect(store.writeState('a/b/c', 1, stateJson)).rejects.toThrow('repository không hợp lệ');
  });

  it('has required methods', () => {
    expect(typeof store.branchName).toBe('function');
    expect(typeof store.readState).toBe('function');
    expect(typeof store.writeState).toBe('function');
  });
});