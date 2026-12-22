import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AcceptCommandMap } from '../../src/scripts/claude_setup/AcceptCommandMap';
import { PluginInstaller } from '../../src/scripts/claude_setup/PluginInstaller';

describe('PluginInstaller', () => {
  beforeEach(() => {
    delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
  });

  afterEach(() => {
    delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
  });

  it('bỏ qua cài khi SDLC_SKIP_PLUGIN_INSTALL=1', async () => {
    process.env.SDLC_SKIP_PLUGIN_INSTALL = '1';
    const inst = new PluginInstaller();
    const res = await inst.install(['p1'], 'architect');
    expect(res.skipped).toBe(true);
    expect(res.results).toEqual([]);
  });

  it('spawn đúng lệnh `claude plugin install --yes <plugin>` qua runner', async () => {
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

  it('thất bại khi runner báo lỗi, có accept command từ AcceptCommandMap', async () => {
    const map = new AcceptCommandMap({ envValue: 'p1:accept-cmd' });
    const calls: string[][] = [];
    const inst = new PluginInstaller({
      acceptCommandMap: map,
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return { ok: false, error: 'boom' };
      },
    });
    const res = await inst.install(['p1'], 'architect');
    expect(res.results).toEqual([
      { plugin: 'p1', success: false, error: 'boom' },
    ]);
    expect(calls).toEqual([
      [
        'claude',
        'plugin',
        'install',
        '--yes',
        '--accept-command',
        'accept-cmd',
        'p1',
      ],
    ]);
  });

  it('dùng binary CLI tùy chỉnh qua props.cmd', async () => {
    let used = '';
    const inst = new PluginInstaller({
      cmd: 'claude-code',
      run: async (cmd, _args) => {
        used = cmd;
        return { ok: true };
      },
    });
    await inst.install(['p1'], 'architect');
    expect(used).toBe('claude-code');
  });

  it('chống plugins chứa phần tử rỗng và role rỗng', async () => {
    const inst = new PluginInstaller();
    await expect(inst.install([''], 'architect')).rejects.toThrow();
    await expect(inst.install(['p1'], '')).rejects.toThrow();
  });
});
