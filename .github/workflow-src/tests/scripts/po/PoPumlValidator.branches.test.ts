import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PoPumlValidator } from '../../../src/scripts/po/PoPumlValidator';

const mocks = vi.hoisted(() => ({ execFile: vi.fn() }));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));

const OK_PUML = '@startuml\nA -> B\n@enduml\n';

describe('PoPumlValidator branches (Q6)', () => {
  let tmp = '';
  let jar = '';

  const okPuml = (): string => {
    const file = path.join(tmp, 'ok.puml');
    writeFileSync(file, OK_PUML);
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
    tmp = mkdtempSync(path.join(os.tmpdir(), 'puml-branch-test-'));
    jar = path.join(tmp, 'plantuml.jar');
    writeFileSync(jar, 'jar');
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  // ── branch: line 21 if (starts !== ends) in structuralErrors ────────────
  it('structuralErrors: mismatched @startuml/@enduml counts -> returns error', () => {
    const file = path.join(tmp, 'mismatch.puml');
    const content = '@startuml\nA -> B\n'; // 1 start, 0 end
    const errors = PoPumlValidator.structuralErrors(file, content);
    expect(errors[0]).toContain('thiếu cân bằng');
    expect(errors[0]).toContain('@startuml(1)/@enduml(0)');
  });

  it('structuralErrors: balanced @startuml/@enduml -> returns empty', () => {
    const file = path.join(tmp, 'balanced.puml');
    const errors = PoPumlValidator.structuralErrors(file, OK_PUML);
    expect(errors).toEqual([]);
  });

  // ── branch: line 54 cond-expr in runCheckOnly callback ────────────────
  it('runCheckOnly: java error with message -> rejects', async () => {
    mocks.execFile.mockImplementationOnce(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null, stdout: string, stderr: string) => void,
      ) => cb(new Error('java not found'), '', ''),
    );
    // line 54 coverage: combined is empty, uses error.message
    await expect(
      PoPumlValidator['runCheckOnly'](['ok.puml'], jar),
    ).rejects.toThrow('plantuml -checkonly failed: java not found');
  });

  it('runCheckOnly: java error with stdout -> rejects with stdout', async () => {
    mocks.execFile.mockImplementationOnce(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null, stdout: string, stderr: string) => void,
      ) => cb(new Error('exit 1'), 'Syntax error at line 5', ''),
    );
    // line 54 coverage: combined is not empty
    await expect(
      PoPumlValidator['runCheckOnly'](['ok.puml'], jar),
    ).rejects.toThrow('plantuml -checkonly failed: Syntax error at line 5');
  });

  // ── branch: line 94 if (out !== '') in validate ────────────────────────
  it('validate: java -checkonly produces stdout -> fail-closed', async () => {
    mocks.execFile.mockImplementationOnce(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null, stdout: string, stderr: string) => void,
      ) => cb(null, 'Error: syntax error', ''),
    );
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(false);
    expect(r.errors).toContain('Error: syntax error');
  });

  it('validate: java -checkonly empty output -> ok', async () => {
    mocks.execFile.mockImplementationOnce(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: Error | null, stdout: string, stderr: string) => void,
      ) => cb(null, '', ''),
    );
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  // ── branch: line 102 cond-expr in catch block ──────────────────────────
  it('validate: non-Error thrown -> returns error with String() message', async () => {
    mocks.execFile.mockImplementationOnce(() => {
      throw 'string error';
    });
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('PlantUML validator lỗi: string error');
  });

  it('validate: Error thrown -> returns error with err.message', async () => {
    mocks.execFile.mockImplementationOnce((_, _2, _3, cb) => {
      cb(new Error('java crashed'), '', '');
    });
    const r = await PoPumlValidator.validate([okPuml()], jar);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('plantuml -checkonly failed: java crashed');
  });

  // ── existing-ish: empty files / missing files ──────────────────────────
  it('validate: empty files array -> ok', async () => {
    const r = await PoPumlValidator.validate([], jar);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('validate: missing jar -> fail-closed', async () => {
    const missingJar = path.join(tmp, 'missing.jar');
    const r = await PoPumlValidator.validate([okPuml()], missingJar);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('thiếu jar');
  });

  it('validate: unreadable file -> fail-closed with error message', async () => {
    const r = await PoPumlValidator.validate(
      [path.join(tmp, 'missing.puml')],
      jar,
    );
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain('không đọc được file');
  });

  it('validate: multiple files mixed ok/fail', async () => {
    const goodFile = okPuml();
    const badFile = path.join(tmp, 'bad.puml');
    writeFileSync(badFile, '@startuml'); // balanced=false

    const r = await PoPumlValidator.validate([goodFile, badFile], jar);
    expect(r.ok).toBe(false);
    // Structural errors are collected first.
    expect(r.errors[0]).toContain('thiếu cân bằng');
  });
});
