import { createReadStream, existsSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { bad, readJson } from '../app.ts';
import { exportFileName, exportMarkdown, exportTranscript } from '../exporter.ts';
import { deleteMeeting, getMeeting, getSpeakers, listMeetings, replaceSegments, saveSpeaker, setMeetingFolders, updateMeeting } from '../store.ts';

export function meetingRoutes(app: Hono, deps: AppDeps): void {
  const { db, config, queue } = deps;
  const dirOf = (id: string) => join(config.meetingsDir, id);

  app.get('/api/meetings', (c) => {
    const q = c.req.query();
    return c.json(listMeetings(db, { tab: q.tab === 'incomplete' ? 'incomplete' : 'reports', q: q.q, from: q.from, to: q.to, source: q.source, folder: q.folder }));
  });

  app.get('/api/meetings/:id', (c) => {
    const m = getMeeting(db, c.req.param('id'));
    return m ? c.json(m) : c.json({ error: 'Meeting not found' }, 404);
  });

  app.patch('/api/meetings/:id', async (c) => {
    const id = c.req.param('id');
    const m = getMeeting(db, id);
    if (!m) return c.json({ error: 'Meeting not found' }, 404);
    const body = await readJson(c);
    if (typeof body.title === 'string') {
      if (!body.title.trim()) return bad(c, 'A title cannot be empty.');
      updateMeeting(db, id, { title: body.title.trim(), titleEdited: true });
    }
    if (typeof body.notes === 'string') updateMeeting(db, id, { notes: body.notes });
    if (typeof body.summary === 'string' && m.report) updateMeeting(db, id, { report: { ...m.report, summary: body.summary.trim() } });
    return c.json(getMeeting(db, id));
  });

  app.delete('/api/meetings/:id', (c) => {
    const id = c.req.param('id');
    if (!getMeeting(db, id)) return c.json({ error: 'Meeting not found' }, 404);
    deleteMeeting(db, id);
    rmSync(dirOf(id), { recursive: true, force: true });
    return c.json({ ok: true });
  });

  app.post('/api/meetings/:id/retry', (c) => {
    const id = c.req.param('id');
    if (!getMeeting(db, id)) return c.json({ error: 'Meeting not found' }, 404);
    updateMeeting(db, id, { status: 'queued', error: null });
    queue.push(id);
    return c.json({ ok: true });
  });

  /** Throws the transcript away and builds it again from the kept audio, using the language chosen in Settings. */
  app.post('/api/meetings/:id/retranscribe', (c) => {
    const id = c.req.param('id');
    if (!getMeeting(db, id)) return c.json({ error: 'Meeting not found' }, 404);
    replaceSegments(db, id, []);
    updateMeeting(db, id, { status: 'queued', error: null });
    queue.push(id);
    return c.json({ ok: true });
  });

  app.post('/api/meetings/:id/regenerate', async (c) => {
    const id = c.req.param('id');
    if (!getMeeting(db, id)) return c.json({ error: 'Meeting not found' }, 404);
    const { template } = await readJson(c);
    if (template !== 'recap' && template !== 'interview') return bad(c, 'Unknown template.');
    updateMeeting(db, id, { template, status: 'queued', error: null });
    queue.push(id);
    return c.json({ ok: true });
  });

  app.put('/api/meetings/:id/speakers/:key', async (c) => {
    const { id, key } = c.req.param();
    const speaker = getSpeakers(db, id).find((s) => s.key === key);
    if (!speaker) return c.json({ error: 'Speaker not found' }, 404);
    const { name } = await readJson(c);
    if (typeof name !== 'string' || !name.trim()) return bad(c, 'A name cannot be empty.');
    saveSpeaker(db, id, { ...speaker, name: name.trim() });
    return c.json(getSpeakers(db, id));
  });

  app.put('/api/meetings/:id/folders', async (c) => {
    const id = c.req.param('id');
    if (!getMeeting(db, id)) return c.json({ error: 'Meeting not found' }, 404);
    const { folderIds } = await readJson(c);
    if (!Array.isArray(folderIds)) return bad(c, 'folderIds must be a list.');
    setMeetingFolders(db, id, folderIds.map(String));
    return c.json(getMeeting(db, id)!.folderIds);
  });

  app.get('/api/meetings/:id/export', (c) => {
    const m = getMeeting(db, c.req.param('id'));
    if (!m) return c.json({ error: 'Meeting not found' }, 404);
    const txt = c.req.query('format') === 'txt';
    const name = exportFileName(m, txt ? 'txt' : 'md');
    return c.body(txt ? exportTranscript(m) : exportMarkdown(m), 200, {
      'content-type': `${txt ? 'text/plain' : 'text/markdown'}; charset=utf-8`,
      'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
  });

  app.get('/api/meetings/:id/audio', (c) => {
    const id = c.req.param('id');
    const file = join(dirOf(id), 'audio.m4a');
    if (!/^[\w.-]+$/.test(id) || !existsSync(file)) return c.json({ error: 'No audio for this meeting' }, 404);
    const size = statSync(file).size;
    const headers: Record<string, string> = { 'content-type': 'audio/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? '');
    if (!range || (range[1] === '' && range[2] === '')) {
      return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { status: 200, headers: { ...headers, 'content-length': String(size) } });
    }
    const start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
    const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) },
    });
  });
}
