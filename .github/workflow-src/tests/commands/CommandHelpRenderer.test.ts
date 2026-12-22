import { describe, expect, it } from 'vitest';

import { CommandHelpRenderer } from '../../src/scripts/commands/CommandHelpRenderer';

describe('CommandHelpRenderer', () => {
  const renderer = new CommandHelpRenderer();

  it('render trả bảng lệnh đầy đủ', () => {
    const out = renderer.render();
    expect(out).toContain('/po');
    expect(out).toContain('/architect');
    expect(out).toContain('/help');
    expect(out).toContain('Danh sách lệnh SDLC');
  });

  it('render trả chuỗi không rỗng', () => {
    expect(renderer.render().length).toBeGreaterThan(0);
  });
});
