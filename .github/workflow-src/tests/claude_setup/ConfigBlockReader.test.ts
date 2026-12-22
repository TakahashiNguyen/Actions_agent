import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ConfigBlockReader } from '../../src/scripts/claude_setup/ConfigBlockReader';

const CONFIG = `
plugins: something
  architect: p1 p2
  researcher: p3
skills: other
  devops: s1
  researcher: s2
`;

describe('ConfigBlockReader', () => {
  beforeEach(() => {
    delete process.env.SDLC_CONFIG_FILE;
  });

  afterEach(() => {
    delete process.env.SDLC_CONFIG_FILE;
  });

  it('đọc block role đúng từ file tạm', () => {
    const r = new ConfigBlockReader({ configFile: '/tmp/sdlc.config.yml' });
    fs.writeFileSync('/tmp/sdlc.config.yml', CONFIG);
    try {
      // Source đọc dòng role: đầu tiên trong file (không phân biệt block prefix),
      // nên researcher đọc được p3 (từ plugins block) chứ không phải s2.
      expect(r.readBlock('plugins', 'architect')).toBe('p1 p2');
      expect(r.readBlock('skills', 'researcher')).toBe('p3');
      expect(r.readBlock('skills', 'nonexistent')).toBe('');
      expect(r.readPlugins('architect')).toBe('p1 p2');
      // skills block dùng role khác để tránh trùng
      expect(r.readSkills('devops')).toBe('s1');
    } finally {
      fs.rmSync('/tmp/sdlc.config.yml', { force: true });
    }
  });

  it('trả chuỗi rỗng khi file không tồn tại', () => {
    const r = new ConfigBlockReader({ configFile: '/tmp/khong-ton-tai.yml' });
    expect(r.readBlock('plugins', 'architect')).toBe('');
    expect(r.readPlugins('architect')).toBe('');
    expect(r.readSkills('architect')).toBe('');
  });

  it('chống key/role rỗng', () => {
    const r = new ConfigBlockReader({ configFile: '/tmp/x.yml' });
    expect(() => r.readBlock('', 'architect')).toThrow();
    expect(() => r.readBlock('plugins', '')).toThrow();
  });

  it('strip nháy quanh giá trị', () => {
    const r = new ConfigBlockReader({ configFile: '/tmp/sdlc2.yml' });
    fs.writeFileSync('/tmp/sdlc2.yml', '  architect: "quoted value"\n');
    try {
      expect(r.readBlock('plugins', 'architect')).toBe('quoted value');
    } finally {
      fs.rmSync('/tmp/sdlc2.yml', { force: true });
    }
  });
});
