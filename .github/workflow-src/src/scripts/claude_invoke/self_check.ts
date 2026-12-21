/**
 * Self-check assert-based cho module claude_invoke.
 * Kiểm tra: ConfigReader parsing, ModelResolver, ContextLoader với file tạm.
 */

import * as fs from 'fs';
import * as path from 'path';
import { ConfigReader } from './ConfigReader';
import { ContextLoader } from './ContextLoader';
import { ModelResolver } from './ModelResolver';

const TEST_CONFIG_DIR = '/tmp/test_config_cli';

function setupTestConfig(): string {
  fs.mkdirSync(TEST_CONFIG_DIR, { recursive: true });
  const config = `# SDLC agent workflow configuration.

default_model: auto
max_turns: 40
timeout_minutes: 30
models_override: {}
skills: {}
plugins: {}
`.trim();
  const p = path.join(TEST_CONFIG_DIR, 'sdlc.config.yml');
  fs.writeFileSync(p, config);
  return p;
}

function cleanup(): void {
  fs.rmSync(TEST_CONFIG_DIR, { recursive: true });
}

// Override ConfigReader (static readonly) trỏ tới config test
const testConfigPath = setupTestConfig();
(ConfigReader as unknown as Record<string, string>)['configPath'] =
  testConfigPath;

try {
  // Test ConfigReader
  console.log('=== Test ConfigReader ===');
  const defaultModel = ConfigReader.getDefaultModel();
  if (defaultModel !== 'auto') {
    throw new Error(`FAIL: getDefaultModel, got ${defaultModel}`);
  }
  const maxTurns = ConfigReader.getMaxTurns();
  if (maxTurns !== 40) {
    throw new Error(`FAIL: getMaxTurns, got ${maxTurns}`);
  }
  const timeoutMinutes = ConfigReader.getTimeoutMinutes();
  if (timeoutMinutes !== 30) {
    throw new Error(`FAIL: getTimeoutMinutes, got ${timeoutMinutes}`);
  }
  if (ConfigReader.getModelOverride('architect') !== null) {
    throw new Error('FAIL: getModelOverride should be null');
  }
  if (ConfigReader.getSkills('architect').length !== 0) {
    throw new Error('FAIL: getSkills should be []');
  }
  if (ConfigReader.getPlugins('architect').length !== 0) {
    throw new Error('FAIL: getPlugins should be []');
  }
  console.log('ConfigReader: ALL TESTS PASSED');
} finally {
  (ConfigReader as unknown as Record<string, string>)['configPath'] =
    path.resolve(process.cwd(), '.github/workflows/config/sdlc.config.yml');
  cleanup();
}

// --- Test ModelResolver ---

console.log('=== Test ModelResolver ===');

let result = ModelResolver.resolveModel('auto', 'sonnet-3.5');
if (result !== 'sonnet-3.5') {
  throw new Error(`FAIL: resolveModel role override, got ${result}`);
}
result = ModelResolver.resolveModel('auto', null);
if (result !== null) {
  throw new Error(`FAIL: resolveModel no env, got ${result}`);
}
process.env.ANTHROPIC_MODEL = 'claude-3-opus-20240229';
result = ModelResolver.resolveModel('auto', null);
if (result !== 'claude-3-opus-20240229') {
  throw new Error(`FAIL: resolveModel ANTHROPIC_MODEL, got ${result}`);
}
delete process.env.ANTHROPIC_MODEL;
process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'sonnet-latest';
result = ModelResolver.resolveModel('auto', null);
if (result !== 'sonnet-latest') {
  throw new Error(
    `FAIL: resolveModel ANTHROPIC_DEFAULT_SONNET_MODEL, got ${result}`,
  );
}
delete process.env.ANTHROPIC_DEFAULT_SONNET_MODEL;

console.log('ModelResolver: ALL TESTS PASSED');

// --- Test ContextLoader ---

console.log('=== Test ContextLoader ===');

const tempRoleDir = '/tmp/test_roles';
const tempSkillsDir = '/tmp/test_skills';

try {
  fs.mkdirSync(tempRoleDir, { recursive: true });
  fs.mkdirSync(tempSkillsDir, { recursive: true });
  fs.writeFileSync(
    path.join(tempRoleDir, 'architect.md'),
    '---\ntitle: Architect Role\n---\nBạn là chuyên gia kiến trúc phần mềm.\n',
  );
  fs.writeFileSync(
    path.join(tempSkillsDir, 'sdlc-conventions.md'),
    '---\ntitle: Conventions\n---\n- Sử dụng TypeScript strict mode\n',
  );

  const loader = ContextLoader as unknown as Record<string, string>;
  const origRolesDir = loader['rolesDir'];
  const origSkillsDir = loader['skillsDir'];
  loader['rolesDir'] = tempRoleDir;
  loader['skillsDir'] = tempSkillsDir;

  try {
    const ctxResult = ContextLoader.loadContext('architect', {
      defaultModel: 'auto',
      modelsOverride: {},
      maxTurns: 40,
      timeoutMinutes: 30,
      skills: { architect: ['sdlc-conventions'] },
      plugins: {},
    });

    if (!ctxResult.context.includes('--- PROMPT ROLE: architect ---')) {
      throw new Error('FAIL: ContextLoader missing role prompt');
    }
    if (!ctxResult.context.includes('--- SKILL: sdlc-conventions ---')) {
      throw new Error('FAIL: ContextLoader missing skill');
    }
    if (
      ctxResult.skills.length !== 1 ||
      ctxResult.skills[0] !== 'sdlc-conventions'
    ) {
      throw new Error('FAIL: ContextLoader skills array');
    }
    console.log('ContextLoader: ALL TESTS PASSED');
  } finally {
    loader['rolesDir'] = origRolesDir;
    loader['skillsDir'] = origSkillsDir;
  }
} finally {
  fs.rmSync(tempRoleDir, { recursive: true, force: true });
  fs.rmSync(tempSkillsDir, { recursive: true, force: true });
}

console.log('=== SELF-CHECK: ALL TESTS PASSED - OK ===');
