import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { bad, readJson } from '../app.ts';
import { createFolder, deleteFolder, listFolders, renameFolder } from '../store.ts';

export function folderRoutes(app: Hono, { db }: AppDeps): void {
  app.get('/api/folders', (c) => c.json(listFolders(db)));

  app.post('/api/folders', async (c) => {
    const { name } = await readJson(c);
    if (typeof name !== 'string' || !name.trim()) return bad(c, 'A folder needs a name.');
    return c.json(createFolder(db, name.trim()));
  });

  app.patch('/api/folders/:id', async (c) => {
    const { name } = await readJson(c);
    if (typeof name !== 'string' || !name.trim()) return bad(c, 'A folder needs a name.');
    return renameFolder(db, c.req.param('id'), name.trim()) ? c.json({ ok: true }) : c.json({ error: 'Folder not found' }, 404);
  });

  app.delete('/api/folders/:id', (c) => (deleteFolder(db, c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'Folder not found' }, 404)));
}
