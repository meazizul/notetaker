import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { readJson } from '../app.ts';
import { getSettings, putSettings } from '../store.ts';

export function settingsRoutes(app: Hono, { db }: AppDeps): void {
  app.get('/api/settings', (c) => c.json(getSettings(db)));
  app.put('/api/settings', async (c) => c.json(putSettings(db, await readJson(c))));
}
