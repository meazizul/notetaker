import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { insertMeeting, meetingExists } from './store.ts';
import { defaultTitle, sourceForApp } from './sources.ts';

export const UPLOAD_EXTENSIONS = ['wav', 'mp3', 'm4a', 'mp4', 'ogg', 'flac', 'webm'];

/** "20261221-090000" -> "2026-12-21T09:00:00" (local time), or null. */
function timeFromId(id: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

/** Imports every finished recorder session that is not a meeting yet. Returns the new meeting ids. */
export function scanSessions(deps: { db: Db; config: Config }): string[] {
  const { db, config } = deps;
  if (!existsSync(config.sessionsDir)) return [];
  const imported: string[] = [];
  for (const entry of readdirSync(config.sessionsDir, { withFileTypes: true })) {
    const id = entry.name;
    if (!entry.isDirectory() || !/^[\w.-]+$/.test(id)) continue;
    const dir = join(config.sessionsDir, id);
    if (!existsSync(join(dir, 'complete'))) continue;
    if (meetingExists(db, id)) {
      rmSync(dir, { recursive: true, force: true }); // a duplicate of a meeting we already have
      continue;
    }
    let meta: { app?: string; startedAt?: string; endedAt?: string } = {};
    try { meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')); } catch { /* fall back to the folder name */ }
    const startedAt = meta.startedAt || timeFromId(id) || new Date().toISOString();
    const source = sourceForApp(meta.app);
    const target = join(config.meetingsDir, id);
    rmSync(target, { recursive: true, force: true });
    renameSync(dir, target);
    insertMeeting(db, { id, title: defaultTitle(source), source, startedAt, endedAt: meta.endedAt || startedAt });
    imported.push(id);
  }
  return imported;
}

/** Turns an uploaded audio file into a queued meeting. Returns its id. */
export function importUpload(deps: { db: Db; config: Config }, tmpPath: string, originalName: string): string {
  const ext = extname(originalName).slice(1).toLowerCase();
  if (!UPLOAD_EXTENSIONS.includes(ext)) throw new Error(`Unsupported file type: .${ext || '?'}`);
  const now = new Date();
  const id = `u${now.toISOString().replace(/\D/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`;
  const dir = join(deps.config.meetingsDir, id);
  mkdirSync(dir, { recursive: true });
  renameSync(tmpPath, join(dir, `source.${ext}`));
  const title = basename(originalName, extname(originalName)).trim() || 'Uploaded recording';
  insertMeeting(deps.db, { id, title, source: 'upload', startedAt: now.toISOString(), endedAt: now.toISOString(), titleEdited: true });
  return id;
}

/** Meetings left waiting or half-processed when the server last stopped. */
export function recoverStuck(db: Db): string[] {
  return (db.prepare("SELECT id FROM meetings WHERE status IN ('queued', 'transcribing', 'analyzing') ORDER BY created_at").all() as { id: string }[]).map((r) => r.id);
}
