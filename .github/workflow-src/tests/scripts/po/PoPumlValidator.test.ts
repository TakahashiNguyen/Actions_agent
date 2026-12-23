import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PoPumlValidator } from '../../../src/scripts/po/PoPumlValidator';

const mocks = vi.hoisted(() => ({ execFile: vi.fn() }));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));

describe('PoPumlValidator (Q6)', () => {
  let tmp = '';
  let jar = '';

  const okPuml = (): string => {
    const file = path.join(tmp, 'ok.puml');
    writeFileSync(file, '@startuml\nA -> B\n@enduml\n');
    return file;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.execFile.mockImplementation(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null, stdout: string, stderr: string) => void,
      ) => {
        cb(null, '', '');
      },
    );
    tmp = mkdtempSync(path.join(os.tmpdir(), 'puml-test-'));
    jar = path.join(tmp, 'plantuml.jar');
    writeFileSync(jar, 'jar');
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('không có file .puml -> ok (không chạy validator)', async () => {
    const r = await PoPumlValidator.validate([], jar);
    expect(r.ok).toBe(true);
    expect(mocks.execFile).not.toHaveBeenCalled();
  });

  it('thiếu jar -> fail-closed (không chạy checker)', async () => {
    const r = await PoPumlValidator.validate(
      [okPuml()],
      path.join(tmp, 'missing.jar'),
    );
    expect(r.ok).toBe(false);
    expect(mocks.execFile).not.toHaveBeenCalled();
  });

  it('không đọc được file .puml -> fail-closed', async () => {
    const r = await PoPumlValidator.validate(['missing.puml'], jar);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('không đọc được file');
  });

  it('exec lỗi (validator crash) -> fail-closed', async () => {
    mocks.execFile.mockImplementation(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null) => void,
      ) => cb(new Error('java missing')),
    );
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('PlantUML validator lỗi');
  });

  it('file .puml hợp lệ, java ok -> pass', async () => {
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(true);
    expect(mocks.execFile).toHaveBeenCalled();
  });
});
