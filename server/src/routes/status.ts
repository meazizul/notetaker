import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';

const HEARTBEAT_MAX_AGE_MS = 15_000;

export function statusRoutes(app: Hono, { config, queue }: AppDeps): void {
  const installed = (tool: string) => isAbsolute(tool) && existsSync(tool);

  app.get('/api/status', (c) => {
    let recorder: { running: boolean; state: string | null; since: string | null } = { running: false, state: null, since: null };
    try {
      const beat = JSON.parse(readFileSync(join(config.dataDir, 'recorder.json'), 'utf8'));
      if (Date.now() - new Date(beat.updatedAt).getTime() < HEARTBEAT_MAX_AGE_MS) {
        recorder = { running: true, state: String(beat.state), since: beat.since ?? null };
      }
    } catch { /* no recorder has checked in */ }
    return c.json({
      dataDir: config.dataDir,
      queue: queue.size(),
      recorder,
      tools: { ffmpeg: installed(config.ffmpeg), whisper: installed(config.whisperCli), whisperModel: existsSync(config.whisperModel), claude: installed(config.claude) },
    });
  });
}
