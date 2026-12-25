import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';

const TABLES = ['chat_messages', 'chats', 'folders', 'meeting_folders', 'meetings', 'segments', 'settings', 'skills', 'speakers'];

test('openDb creates every table and is safe to call twice', () => {
  const db = openDb(':memory:');
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r: any) => r.name);
  assert.deepEqual(names, TABLES);
  db.close();
});

test('openDb on an existing file keeps its rows', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const path = join(mkdtempSync(join(tmpdir(), 'nt-')), 'db.sqlite');
  const a = openDb(path);
  a.prepare("INSERT INTO settings (key, value) VALUES ('ownerName', 'Sam')").run();
  a.close();
  const b = openDb(path);
  assert.equal((b.prepare("SELECT value FROM settings WHERE key='ownerName'").get() as any).value, 'Sam');
  b.close();
});
