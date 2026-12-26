import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { claudeCli } from './ai/claudeCli.ts';
import { probeDuration, splitStereo, toM4a, toStereoM4a } from './audio.ts';
import { ensureDirs, loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { diarize } from './diarize.ts';
import { recoverStuck, scanSessions } from './ingest.ts';
import { createPipeline } from './pipeline.ts';
import { createQueue } from './queue.ts';
import { seedSkills } from './skills.ts';
import { getSettings } from './store.ts';
import { transcribe } from './transcribe.ts';

const config = loadConfig();
ensureDirs(config);
const db = openDb(config.dbPath);
seedSkills(db);
const ai = claudeCli({ command: config.claude, defaultModel: () => getSettings(db).model });

const pipeline = createPipeline({
  db, ai, config,
  transcribe: (file, workDir, language) => transcribe(file, { ffmpeg: config.ffmpeg, whisperCli: config.whisperCli, model: config.whisperModel, language, workDir }),
  diarize,
  mix: (inputs, output) => toM4a(config.ffmpeg, inputs, output),
  stereo: (left, right, output) => toStereoM4a(config.ffmpeg, left, right, output),
  split: (input, left, right) => splitStereo(config.ffmpeg, input, left, right),
  duration: (file) => probeDuration(config.ffmpeg, file),
});
const queue = createQueue((id) => pipeline.process(id), (id, e) => console.error(`Processing ${id} failed:`, e));

for (const id of recoverStuck(db)) queue.push(id);
const scan = () => {
  try { for (const id of scanSessions({ db, config })) queue.push(id); } catch (e) { console.error('Could not scan for new recordings:', e); }
};
scan();
setInterval(scan, 5000);

const app = createApp({ db, config, ai, queue });

const webDist = join(import.meta.dirname, '..', '..', 'web', 'dist');
if (existsSync(join(webDist, 'index.html'))) {
  app.use('/*', serveStatic({ root: relative(process.cwd(), webDist) || '.' }));
  app.get('*', (c) => c.html(readFileSync(join(webDist, 'index.html'), 'utf8')));
} else {
  app.get('/', (c) => c.text('The dashboard has not been built yet. Run: npm run build'));
}

serve({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, () => {
  console.log(`Take Your Notes is running at http://127.0.0.1:${config.port}`);
  console.log(`Data folder: ${config.dataDir}`);
});
