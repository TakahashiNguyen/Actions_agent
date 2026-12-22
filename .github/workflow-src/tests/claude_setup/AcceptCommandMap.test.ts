import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AcceptCommandMap } from '../../src/scripts/claude_setup/AcceptCommandMap';

describe('AcceptCommandMap', () => {
  beforeEach(() => {
    delete process.env.SDLC_PLUGIN_ACCEPT_COMMAND;
  });

  afterEach(() => {
    delete process.env.SDLC_PLUGIN_ACCEPT_COMMAND;
  });

  it('parse env "p1:s1,p2:s2" thành map', () => {
    process.env.SDLC_PLUGIN_ACCEPT_COMMAND = 'p1:s1,p2:s2';
    const m = new AcceptCommandMap();
    expect(m.get('p1')).toBe('s1');
    expect(m.get('p2')).toBe('s2');
    expect(m.get('p3')).toBeUndefined();
  });

  it('trả undefined khi env rỗng', () => {
    const m = new AcceptCommandMap();
    expect(m.toJSON()).toEqual({});
    expect(m.has('p1')).toBe(false);
  });

  it('bỏ qua pair không đúng định dạng (không có ":")', () => {
    process.env.SDLC_PLUGIN_ACCEPT_COMMAND = 'p1:s1,badpair,p2:s2';
    const m = new AcceptCommandMap();
    expect(m.toJSON()).toEqual({ p1: 's1', p2: 's2' });
  });

  it('lấy envValue từ props ưu tiên hơn process.env', () => {
    process.env.SDLC_PLUGIN_ACCEPT_COMMAND = 'env:envcmd';
    const m = new AcceptCommandMap({ envValue: 'prop:propcmd' });
    expect(m.get('prop')).toBe('propcmd');
    expect(m.get('env')).toBeUndefined();
  });

  it('chống plugin rỗng trong get/has', () => {
    const m = new AcceptCommandMap();
    expect(() => m.get('')).toThrow();
    expect(() => m.has('')).toThrow();
  });

  it('toJSON trả bản ghi duy nhất', () => {
    const m = new AcceptCommandMap({ envValue: 'a:x,a:y' });
    expect(m.toJSON()).toEqual({ a: 'y' });
  });
});
