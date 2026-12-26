import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';

export type Config = {
  dataDir: string;
  sessionsDir: string;
  meetingsDir: string;
  uploadsDir: string;
  dbPath: string;
  port: number;
  whisperModel: string;
  ffmpeg: string;
  whisperCli: string;
  claude: string;
};

/**
 * Finds a command-line tool even when the server is started with a minimal PATH
 * (for example from the menu-bar app), by also looking where Homebrew and Claude Code install.
 */
export function findTool(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const dirs = [...(env.PATH ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), '/usr/bin', '/bin'];
  for (const dir of dirs) {
    if (dir && existsSync(join(dir, name))) return join(dir, name);
  }
  return name;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = env.TAKEYOURNOTES_DATA_DIR || join(homedir(), 'Library', 'Application Support', 'TakeYourNotes');
  return {
    dataDir,
    sessionsDir: join(dataDir, 'sessions'),
    meetingsDir: join(dataDir, 'meetings'),
    uploadsDir: join(dataDir, 'uploads'),
    dbPath: join(dataDir, 'takeyournotes.sqlite'),
    port: Number(env.TAKEYOURNOTES_PORT) || 4747,
    whisperModel: env.TAKEYOURNOTES_WHISPER_MODEL || join(homedir(), '.cache', 'whisper-cpp', 'ggml-large-v3-turbo.bin'),
    ffmpeg: env.TAKEYOURNOTES_FFMPEG || findTool('ffmpeg', env),
    whisperCli: env.TAKEYOURNOTES_WHISPER_CLI || findTool('whisper-cli', env),
    claude: env.TAKEYOURNOTES_CLAUDE || findTool('claude', env),
  };
}

export function ensureDirs(c: Config): void {
  for (const d of [c.dataDir, c.sessionsDir, c.meetingsDir, c.uploadsDir]) mkdirSync(d, { recursive: true });
}
