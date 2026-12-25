import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { AiError, type AiProvider } from './provider.ts';

export type ClaudeCliOptions = { command?: string; defaultModel?: () => string; timeoutMs?: number };

/** Talks to Claude through the Claude Code command-line tool already signed in on this Mac. */
export function claudeCli(options: ClaudeCliOptions = {}): AiProvider {
  const command = options.command ?? 'claude';
  const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
  const base = (system: string, model?: string) => [
    '-p', '--model', model ?? options.defaultModel?.() ?? 'sonnet',
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
    '--system-prompt', system,
  ];

  function start(args: string[], prompt: string, onLine?: (line: string) => void): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let pending = '';
      let err = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        // Reject straight away: a helper process the command started can hold the output open long after the kill.
        timedOut = true;
        child.kill('SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
        reject(new AiError(`Claude did not answer within ${Math.round(timeoutMs / 60000) || 1} minutes and was stopped.`));
      }, timeoutMs);
      child.stdout.on('data', (d: Buffer) => {
        const text = d.toString();
        out += text;
        if (!onLine) return;
        pending += text;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const l of lines) if (l.trim()) onLine(l);
      });
      child.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-2000); });
      child.on('error', (e) => { clearTimeout(timer); reject(new AiError(`Could not start Claude (${command}): ${e.message}`)); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (timedOut) return;
        if (onLine && pending.trim()) onLine(pending);
        if (code === 0 || out.trim()) resolve(out);
        else reject(new AiError(`Claude exited with code ${code}${err.trim() ? `: ${err.trim().split('\n').pop()}` : ''}`));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  }

  const parse = (line: string): any => {
    try { return JSON.parse(line); } catch { return null; }
  };

  return {
    async json<T>({ system, prompt, schema, model }: { system: string; prompt: string; schema: object; model?: string }): Promise<T> {
      const out = await start([...base(system, model), '--output-format', 'json', '--json-schema', JSON.stringify(schema)], prompt);
      const reply = parse(out.trim());
      if (!reply) throw new AiError(`Claude returned something unreadable: ${out.trim().slice(0, 200)}`);
      if (reply.is_error) throw new AiError(String(reply.result ?? 'Claude reported an error'));
      if (reply.structured_output && typeof reply.structured_output === 'object') return reply.structured_output as T;
      const fromText = typeof reply.result === 'string' ? parse(reply.result.replace(/^```(?:json)?\s*|\s*```$/g, '')) : null;
      if (fromText && typeof fromText === 'object') return fromText as T;
      throw new AiError('Claude did not return the report in the expected format');
    },

    async stream({ system, prompt, model }, onText): Promise<string> {
      let full = '';
      let streamed = '';
      let failure: string | null = null;
      await start([...base(system, model), '--output-format', 'stream-json', '--include-partial-messages', '--verbose'], prompt, (line) => {
        const event = parse(line);
        if (!event) return;
        if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta?.type === 'text_delta') {
          streamed += event.event.delta.text;
          onText(event.event.delta.text);
        } else if (event.type === 'result') {
          if (event.is_error) failure = String(event.result ?? 'Claude reported an error');
          else full = String(event.result ?? '');
        }
      });
      if (failure) throw new AiError(failure);
      if (!full && !streamed) throw new AiError('Claude returned an empty answer');
      if (!streamed && full) onText(full);
      return full || streamed;
    },
  };
}
