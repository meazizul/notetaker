import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { findTool, loadConfig } from '../src/config.ts';

test('findTool returns the full path of a tool that is installed', () => {
  const path = findTool('sh', { PATH: '/nonexistent' });
  assert.ok(isAbsolute(path), path);
});

test('findTool falls back to the bare name when the tool is nowhere to be found', () => {
  assert.equal(findTool('definitely-not-a-tool-xyz', { PATH: '/usr/bin' }), 'definitely-not-a-tool-xyz');
});

test('loadConfig keeps an explicitly configured tool path', () => {
  assert.equal(loadConfig({ TAKEYOURNOTES_FFMPEG: '/custom/ffmpeg', TAKEYOURNOTES_DATA_DIR: '/tmp/x' }).ffmpeg, '/custom/ffmpeg');
});
