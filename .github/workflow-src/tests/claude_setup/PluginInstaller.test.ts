import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AcceptCommandMap } from '../../src/scripts/claude_setup/AcceptCommandMap';
import { PluginInstaller } from '../../src/scripts/claude_setup/PluginInstaller';

beforeEach(() => {
  delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
});

afterEach(() => {
  delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
  vi.restoreAllMocks();
});

describe('PluginInstaller', () => {
  it('SDLC_SKIP_PLUGIN_INSTALL=1 → skipped=true, results rỗng', async () => {
    process.env.SDLC_SKIP_PLUGIN_INSTALL = '1';
    const inst = new PluginInstaller();
    const res = await inst.install(['p1'], 'architect');
    expect(res.skipped).toBe(true);
    expect(res.results).toEqual([]);
  });

  it('cài plugin thành công, không accept-command', async () => {
    const calls: string[][] = [];
    const inst = new PluginInstaller({
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return { ok: true };
      },
    });
    const res = await inst.install(['skill@demo'], 'dev');
    expect(res.skipped).toBe(false);
    expect(res.results).toEqual([{ plugin: 'skill@demo', success: true }]);
    expect(calls).toEqual([
      ['claude', 'plugin', 'install', '--yes', 'skill@demo'],
    ]);
  });

  it('thất bại khi runner báo lỗi ok=false, push error', async () => {
    const calls: string[][] = [];
    const inst = new PluginInstaller({
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return { ok: false, error: 'boom' };
      },
    });
    const res = await inst.install(['p1'], 'architect');
    expect(res.results).toEqual([{ plugin: 'p1', success: false, error: 'boom' }]);
    expect(calls).toEqual([['claude', 'plugin', 'install', '--yes', 'p1']]);
  });

  it('push --accept-command khi accept !== undefined từ AcceptCommandMap', async () => {
    const map = new AcceptCommandMap({ envValue: 'p1:accept-cmd' });
    const run = vi.fn().mockResolvedValue({ ok: true });
    const inst = new PluginInstaller({ acceptCommandMap: map, run });
    await inst.install(['p1'], 'architect');
    expect(run.mock.calls[0]).toEqual([
      'claude',
      ['plugin', 'install', '--yes', '--accept-command', 'accept-cmd', 'p1'],
    ]);
  });

  it('không push --accept-command khi accept undefined', async () => {
    const map = new AcceptCommandMap();
    const run = vi.fn().mockResolvedValue({ ok: true });
    const inst = new PluginInstaller({ acceptCommandMap: map, run });
    await inst.install(['p1'], 'architect');
    expect(run.mock.calls[0][1]).toEqual([
      'plugin',
      'install',
      '--yes',
      'p1',
    ]);
  });

  it('dùng binary CLI tùy chỉnh qua props.cmd', async () => {
    let used = '';
    const inst = new PluginInstaller({
      cmd: 'claude-code',
      run: async (cmd) => {
        used = cmd;
        return { ok: true };
      },
    });
    await inst.install(['p1'], 'architect');
    expect(used).toBe('claude-code');
  });

  it('chống plugins chứa phần tử rỗng (zod)', async () => {
    const inst = new PluginInstaller();
    await expect(inst.install([''], 'architect')).rejects.toThrow();
  });

  it('chống role rỗng (zod)', async () => {
    const inst = new PluginInstaller();
    await expect(inst.install(['p1'], '')).rejects.toThrow();
  });
});

type PluginInstallerPropsType = ConstructorParameters<
  typeof PluginInstaller
>[0];
