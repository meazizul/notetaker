import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { AiProvider } from './ai/provider.ts';
import type { Queue } from './queue.ts';
import { meetingRoutes } from './routes/meetings.ts';
import { folderRoutes } from './routes/folders.ts';
import { uploadRoutes } from './routes/upload.ts';
import { settingsRoutes } from './routes/settings.ts';
import { askRoutes } from './routes/ask.ts';
import { skillRoutes } from './routes/skills.ts';
import { coachingRoutes } from './routes/coaching.ts';
import { statusRoutes } from './routes/status.ts';

export type AppDeps = { db: Db; config: Config; ai: AiProvider; queue: Queue };

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const bad = (c: Context, message: string) => c.json({ error: message }, 400);

export async function readJson(c: Context): Promise<Record<string, any>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HTTPException(400, { message: 'The request body must be a JSON object.' });
  return body;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();

  // The dashboard holds private recordings. Only answer requests addressed to this
  // machine, and refuse changes that another website tries to trigger from the browser.
  app.use('*', async (c, next) => {
    if (!LOCAL_HOSTS.has(new URL(c.req.url).hostname)) return c.json({ error: 'Forbidden' }, 403);
    const origin = c.req.header('origin');
    if (origin && !['GET', 'HEAD'].includes(c.req.method)) {
      let host = '';
      try { host = new URL(origin).hostname; } catch { /* not a URL */ }
      if (!LOCAL_HOSTS.has(host)) return c.json({ error: 'Forbidden' }, 403);
    }
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });

  meetingRoutes(app, deps);
  folderRoutes(app, deps);
  uploadRoutes(app, deps);
  settingsRoutes(app, deps);
  askRoutes(app, deps);
  skillRoutes(app, deps);
  coachingRoutes(app, deps);
  statusRoutes(app, deps);
  return app;
}
