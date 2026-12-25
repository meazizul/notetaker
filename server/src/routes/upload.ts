import { writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { bad } from '../app.ts';
import { importUpload, UPLOAD_EXTENSIONS } from '../ingest.ts';

export function uploadRoutes(app: Hono, deps: AppDeps): void {
  app.post('/api/upload', async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File)) return bad(c, 'Choose an audio file to upload.');
    const ext = extname(file.name).slice(1).toLowerCase();
    if (!UPLOAD_EXTENSIONS.includes(ext)) return bad(c, `Only audio files can be uploaded (${UPLOAD_EXTENSIONS.join(', ')}).`);
    const tmp = join(deps.config.uploadsDir, `tmp-${randomBytes(6).toString('hex')}`);
    writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
    const id = importUpload(deps, tmp, file.name);
    deps.queue.push(id);
    return c.json({ id });
  });
}
