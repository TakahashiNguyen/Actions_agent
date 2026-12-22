/** Helper dùng @octokit/fixtures để mock GitHub API qua nock.
 *  Ví dụ:
 *    import { mock } from '@octokit/fixtures';
 *    import { nockDone } from './mocks/octokit-fixtures';
 *    const api = mock('api.github.com/issues/listComments');
 *    // ... run code ...
 *    api.done();
 */
export { mock } from '@octokit/fixtures';

export function nockDone(api: ReturnType<typeof import('@octokit/fixtures').mock>): void {
  api.done();
}
