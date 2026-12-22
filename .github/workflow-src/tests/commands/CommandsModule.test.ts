import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CommandsModule } from '../../src/scripts/commands/CommandsModule';
import { PermissionChecker } from '../../src/scripts/commands/PermissionChecker';
import { CommandType } from '../../src/scripts/commands/CommandType';

describe('CommandsModule', () => {
  const origRepo = process.env.GITHUB_REPOSITORY;
  const origToken = process.env.GITHUB_TOKEN;

  beforeEach(() => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    process.env.GITHUB_TOKEN = 'test-token';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (origRepo === undefined) {
      delete process.env.GITHUB_REPOSITORY;
    } else {
      process.env.GITHUB_REPOSITORY = origRepo;
    }
    if (origToken === undefined) {
      delete process.env.GITHUB_TOKEN;
    } else {
      process.env.GITHUB_TOKEN = origToken;
    }
  });

  it('parseCommand trích xuất lệnh hợp lệ', () => {
    const module = new CommandsModule();
    const cmd = module.parseCommand('/po làm chi tiết yêu cầu');
    expect(cmd).not.toBeNull();
    expect(cmd!.getType()).toBe(CommandType.PO);
    expect(cmd!.getRaw()).toBe('/po làm chi tiết yêu cầu');
  });

  it('parseCommand trả về null khi không có lệnh', () => {
    const module = new CommandsModule();
    expect(module.parseCommand('xin chào mọi người')).toBeNull();
    expect(module.parseCommand('')).toBeNull();
  });

  it('extractArgument lấy đối số sau lệnh', () => {
    const module = new CommandsModule();
    expect(module.extractArgument('/choose 2', '/choose')).toBe('2');
    expect(module.extractArgument('x\n/combine 1+3\n', '/combine')).toBe('1+3');
    expect(module.extractArgument('không có lệnh', '/po')).toBe('');
  });

  it('validate wrappers around CommandValidator', () => {
    const module = new CommandsModule();
    expect(module.validate('/dev')).toEqual({ valid: true });
    expect(module.validate('/not-a-cmd').valid).toBe(false);
  });

  it('renderHelp trả về bảng lệnh', () => {
    const module = new CommandsModule();
    const help = module.renderHelp();
    expect(help).toContain('/po');
    expect(help).toContain('/help');
    expect(help).toContain('Danh sách lệnh SDLC');
  });

  it('authorPermission delegate to PermissionChecker', async () => {
    vi.spyOn(PermissionChecker.prototype, 'authorPermission').mockResolvedValue(
      'maintain',
    );
    const module = new CommandsModule();
    expect(await module.authorPermission('bob')).toBe('maintain');
  });

  it('isWriteUser delegate to PermissionChecker', async () => {
    vi.spyOn(PermissionChecker.prototype, 'isWriteUser').mockResolvedValue(
      true,
    );
    const module = new CommandsModule();
    expect(await module.isWriteUser('bob')).toBe(true);
  });
});
