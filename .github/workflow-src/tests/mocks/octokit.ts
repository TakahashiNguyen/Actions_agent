import { vi } from 'vitest';

/** Mock trung tâm cho @octokit/rest: các test import file này để Octokit
 *  không gọi thật GitHub REST API. */
export const mockPullsGet = vi.fn();
export const mockReposGetCollaboratorPermissionLevel = vi.fn();

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn(() => ({
    rest: {
      pulls: { get: mockPullsGet },
      repos: {
        getCollaboratorPermissionLevel: mockReposGetCollaboratorPermissionLevel,
      },
    },
  })),
}));
