import assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { AcceptCommandMap } from './AcceptCommandMap';
import { ConfigBlockReader } from './ConfigBlockReader';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-setup-test-'));
const configFile = path.join(tmpDir, 'sdlc.config.yml');

fs.writeFileSync(
  configFile,
  [
    'plugins:',
    '  plugin-dev: "mcp@context7 skill@demo"',
    '  plugin-tester: skill@demo',
    'skills:',
    '  skill-dev: "sdlc-conventions state-contract"',
    '  skill-tester: sdlc-conventions',
  ].join('\n'),
);

const reader = new ConfigBlockReader({ configFile });

assert.strictEqual(reader.readPlugins('plugin-dev'), 'mcp@context7 skill@demo');
assert.strictEqual(reader.readPlugins('plugin-tester'), 'skill@demo');
assert.strictEqual(
  reader.readSkills('skill-dev'),
  'sdlc-conventions state-contract',
);
assert.strictEqual(reader.readSkills('skill-tester'), 'sdlc-conventions');
assert.strictEqual(reader.readPlugins('nonexistent'), '');
assert.strictEqual(reader.readSkills('nonexistent'), '');

// Không trùng lặp block: role chỉ có trong skills không xuất hiện trong plugins và ngược lại.
const map = new AcceptCommandMap({ envValue: 'p1:s1,p2:s2' });
assert.strictEqual(map.get('p1'), 's1');
assert.strictEqual(map.get('p2'), 's2');
assert.strictEqual(map.get('missing'), undefined);
assert.strictEqual(map.has('p1'), true);
assert.strictEqual(map.has('missing'), false);

const emptyMap = new AcceptCommandMap({ envValue: '' });
assert.strictEqual(emptyMap.get('p1'), undefined);

const malformed = new AcceptCommandMap({ envValue: 'nocolon,p3:s3,' });
assert.strictEqual(malformed.get('p3'), 's3');
assert.strictEqual(malformed.get('nocolon'), undefined);

fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('OK');
