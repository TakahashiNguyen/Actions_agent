/** Helper dùng @octokit/fixtures để mock GitHub API qua nock.
 *  Ví dụ:
 *    import { mock } from '@octokit/fixtures';
 *    import { nockDone } from './mocks/octokit-fixtures';
 *    const api = mock('api.github.com/issues/listComments');
 *    // ... run code ...
 *    api.done();
 */
export { mock } from '@octokit/types';

interface OctokitMockApi {
  done(): void;
  pending(): unknown[];
  isDone(): boolean;
  explain(error: unknown): never;
}

export function nockDone(api: OctokitMockApi): void {
  api.done();
}
