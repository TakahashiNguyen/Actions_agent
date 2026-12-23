import { Octokit } from '@octokit/rest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PoFlow } from '../../../src/scripts/po/PoFlow';
import { PoPumlValidator } from '../../../src/scripts/po/PoPumlValidator';

vi.mock('../../../src/scripts/po/PoPumlValidator', () => ({
  PoPumlValidator: {
    validate: vi.fn(async () => ({ ok: true, errors: [] })),
  },
}));

const validated = vi.mocked(PoPumlValidator.validate);

describe('PoFlow internal functions (toOctokitLike, plantUmlJar)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
    validated.mockResolvedValue({ ok: true, errors: [] });
    delete process.env.PLANTUML_JAR;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('plantUmlJar: empty env -> empty string', async () => {
    delete process.env.PLANTUML_JAR;
    expect(PoFlow.plantUmlJar()).toBe('');
  });

  it('plantUmlJar: file not exists -> empty string', async () => {
    process.env.PLANTUML_JAR = '/nonexistent/plantuml.jar';
    expect(PoFlow.plantUmlJar()).toBe('');
  });

  it('plantUmlJar: file exists -> returns path', async () => {
    const file = mkdtempSync(path.join(os.tmpdir(), 'jar-')) + '/plantuml.jar';
    writeFileSync(file, 'jar');
    process.env.PLANTUML_JAR = file;
    expect(PoFlow.plantUmlJar()).toBe(file);
    rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it('toOctokitLike: returns bound methods from CliCommands octokit', async () => {
    const mockOctokit = Object.assign(new Octokit({ auth: 'mock-token' }), {
      rest: {
        pulls: {
          create: vi.fn(async (input: { head: string }) => ({
            data: { number: 1, head: input.head },
          })),
          merge: vi.fn(async () => ({ data: { sha: 'abc' } })),
        },
        issues: {
          listLabelsOnIssue: vi.fn(async () => ({ data: [] })),
          addLabels: vi.fn(async () => ({ data: [] })),
          removeLabel: vi.fn(async () => ({ data: [] })),
          createComment: vi.fn(async () => ({ data: [] })),
          listComments: vi.fn(async () => ({ data: [] })),
        },
      },
    });
    const adapted = PoFlow.toOctokitLike(mockOctokit);
    expect(typeof adapted.rest.pulls.create).toBe('function');
    expect(typeof adapted.rest.pulls.merge).toBe('function');
    expect(typeof adapted.rest.issues.listLabelsOnIssue).toBe('function');
    expect(typeof adapted.rest.issues.addLabels).toBe('function');
    expect(typeof adapted.rest.issues.removeLabel).toBe('function');
    expect(typeof adapted.rest.issues.createComment).toBe('function');
    expect(typeof adapted.rest.issues.listComments).toBe('function');
    // Call through to verify delegation works
    await adapted.rest.pulls.create({
      owner: 'o',
      repo: 'r',
      head: 'h',
      base: 'b',
      title: 't',
      body: 'b',
    });
    expect(mockOctokit.rest.pulls.create).toHaveBeenCalledWith({
      owner: 'o',
      repo: 'r',
      head: 'h',
      base: 'b',
      title: 't',
      body: 'b',
    });
  });
});
