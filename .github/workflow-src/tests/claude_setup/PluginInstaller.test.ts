import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PluginInstaller } from '../../src/scripts/claude_setup/PluginInstaller';
import { AcceptCommandMap } from '../../src/scripts/claude_setup/AcceptCommandMap';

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

  it('không cài được qua Node SDK → mỗi plugin là kết quả lỗi success=false', async () => {
    const inst = new PluginInstaller();
    const res = await inst.install(['p1', 'p2'], 'architect');
    expect(res.skipped).toBe(false);
    expect(res.results).toEqual([
      { plugin: 'p1', success: false, error: expect.any(String) },
      { plugin: 'p2', success: false, error: expect.any(String) },
    ]);
    expect(res.results[0].error).toContain('cài thủ công');
  });

  it('chống plugins chứa phần tử rỗng và role rỗng', async () => {
    const inst = new PluginInstaller();
    await expect(inst.install([''], 'architect')).rejects.toThrow();
    await expect(inst.install(['p1'], '')).rejects.toThrow();
  });

  it('dùng accept command từ AcceptCommandMap trong thông báo lỗi', async () => {
    const map = new AcceptCommandMap({ envValue: 'p1:accept-cmd' });
    const inst = new PluginInstaller({ acceptCommandMap: map });
    const res = await inst.install(['p1'], 'architect');
    expect(res.results[0].error).toContain('--accept-command accept-cmd');
  });

  it('dùng AcceptCommandMap mặc định khi không truyền props', async () => {
    delete process.env.SDLC_PLUGIN_ACCEPT_COMMAND;
    const inst = new PluginInstaller();
    const res = await inst.install(['p1'], 'architect');
    expect(res.results[0].error).toContain('claude plugin install --yes');
  });
});
