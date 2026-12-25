import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const PCM_RATE = 16000;

export class CommandError extends Error {}

/** Long enough for a three-hour meeting, short enough that one stuck program cannot block every later meeting for good. */
export const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;

export function run(cmd: string, args: string[], input?: string | Buffer, options: { timeoutMs?: number } = {}): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    let timedOut = false;
    const limit = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = setTimeout(() => {
      // Reject straight away: a helper process the command started can hold the output open long after the kill.
      timedOut = true;
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new CommandError(`${basename(cmd)} took too long (over ${Math.round(limit / 60000)} minutes) and was stopped.`));
    }, limit);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-8000); });
    child.on('error', (e) => { clearTimeout(timer); reject(new CommandError(`Could not run ${cmd}: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: err });
      else reject(new CommandError(`${cmd} exited with code ${code}: ${err.trim().split('\n').slice(-3).join(' ')}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Decodes any audio file to 16 kHz mono 16-bit samples. */
export async function readPcm(ffmpeg: string, file: string): Promise<Int16Array> {
  const { stdout } = await run(ffmpeg, ['-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(PCM_RATE), '-f', 's16le', '-']);
  const aligned = new ArrayBuffer(stdout.length - (stdout.length % 2));
  new Uint8Array(aligned).set(stdout.subarray(0, aligned.byteLength));
  return new Int16Array(aligned);
}

export function writeWav(path: string, pcm: Int16Array, rate = PCM_RATE): void {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

/** Mixes one or more tracks into a single compressed file for playback. */
export async function toM4a(ffmpeg: string, inputs: string[], output: string): Promise<void> {
  const args = ['-loglevel', 'error', '-y'];
  for (const i of inputs) args.push('-i', i);
  if (inputs.length > 1) args.push('-filter_complex', `amix=inputs=${inputs.length}:duration=longest:normalize=0,alimiter=limit=0.95`);
  args.push('-vn', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', '-f', 'mp4', output);
  await run(ffmpeg, args);
}

/** Stores two tracks side by side in one small file (left = first, right = second) so they can be told apart later. */
export async function toStereoM4a(ffmpeg: string, left: string, right: string, output: string): Promise<void> {
  const mono = (i: number, label: string) => `[${i}:a]aresample=${PCM_RATE},aformat=sample_fmts=fltp:channel_layouts=mono,apad[${label}]`;
  const seconds = Math.max(await probeDuration(ffmpeg, left).catch(() => 0), await probeDuration(ffmpeg, right).catch(() => 0)) || 1;
  await run(ffmpeg, [
    '-loglevel', 'error', '-y', '-i', left, '-i', right,
    '-filter_complex', `${mono(0, 'l')};${mono(1, 'r')};[l][r]join=inputs=2:channel_layout=stereo[out]`,
    '-map', '[out]', '-t', String(seconds), '-c:a', 'aac', '-b:a', '64k', '-f', 'mp4', output,
  ]);
}

/** The reverse of toStereoM4a: writes the left and right channels as two WAV files. */
export async function splitStereo(ffmpeg: string, input: string, left: string, right: string): Promise<void> {
  await run(ffmpeg, [
    '-loglevel', 'error', '-y', '-i', input,
    '-filter_complex', 'channelsplit=channel_layout=stereo[l][r]',
    '-map', '[l]', '-ar', String(PCM_RATE), left, '-map', '[r]', '-ar', String(PCM_RATE), right,
  ]);
}

export async function probeDuration(ffmpeg: string, file: string): Promise<number> {
  const ffprobe = ffmpeg.includes('/') ? join(dirname(ffmpeg), 'ffprobe') : 'ffprobe';
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(stdout.toString().trim()) || 0;
}
