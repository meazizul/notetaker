export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return `${Math.round(seconds)}s`;
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

const DATE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export const formatDate = (iso: string) => DATE.format(new Date(iso));
export const formatShortDate = (iso: string) => SHORT.format(new Date(iso));
export const formatClock = (iso: string) => CLOCK.format(new Date(iso));

export function formatTimeRange(startIso: string, durationSeconds: number): string {
  const start = new Date(startIso);
  return `${CLOCK.format(start)} - ${CLOCK.format(new Date(start.getTime() + durationSeconds * 1000))}`;
}

/** Sunday-to-Saturday week containing the date, e.g. "Week of Dec 20 - Dec 26, 2026". */
export function weekOf(iso: string): { key: string; label: string } {
  const d = new Date(iso);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return { key: `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`, label: `Week of ${SHORT.format(start)} - ${SHORT.format(end)}, ${end.getFullYear()}` };
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

const PALETTE = ['#0f766e', '#b45309', '#4338ca', '#be123c', '#0369a1', '#4d7c0f', '#7e22ce'];
export const speakerColor = (index: number) => PALETTE[index % PALETTE.length]!;

/** Every place a meeting can come from, in the order the filter lists them. */
export const SOURCES: Record<string, string> = {
  zoom: 'Zoom',
  browser: 'Web browser',
  teams: 'Microsoft Teams',
  slack: 'Slack',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  webex: 'Webex',
  signal: 'Signal',
  telegram: 'Telegram',
  manual: 'Manual recording',
  upload: 'Upload',
  meeting: 'Meeting',
};
export const sourceLabel = (source: string) => SOURCES[source] ?? source;

export function scoreLabel(score: number): { text: string; tone: 'good' | 'ok' | 'low' } {
  if (score >= 75) return { text: 'Good', tone: 'good' };
  if (score >= 50) return { text: 'Fair', tone: 'ok' };
  return { text: 'Low', tone: 'low' };
}

export const STATUS_LABELS: Record<string, string> = {
  queued: 'Waiting to start',
  transcribing: 'Transcribing the audio',
  analyzing: 'Writing the report',
  failed: 'Could not finish',
  ready: 'Ready',
};
