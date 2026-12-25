/** Where a meeting came from: the app the recorder followed, an upload, or a recording started by hand. */

const BROWSERS = new Set(['chrome', 'safari', 'edge', 'firefox', 'arc', 'brave', 'opera', 'vivaldi']);

const LABELS: Record<string, string> = {
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  webex: 'Webex',
  slack: 'Slack',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  signal: 'Signal',
  telegram: 'Telegram',
  browser: 'Web browser',
  upload: 'Upload',
  manual: 'Manual recording',
  meeting: 'Meeting',
};

const MEETING_APPS = new Set(['zoom', 'teams', 'webex']);

/** Turns the app name the recorder wrote into a session into the meeting's source. */
export function sourceForApp(app: string | undefined): string {
  if (!app) return 'meeting';
  if (app === 'us.zoom.xos') return 'zoom'; // what the first version of the recorder wrote
  if (BROWSERS.has(app)) return 'browser';
  return app in LABELS && app !== 'upload' ? app : 'meeting';
}

export function sourceLabel(source: string): string {
  return LABELS[source] ?? source;
}

/** The title a meeting carries until its report suggests a better one. */
export function defaultTitle(source: string): string {
  if (source === 'manual') return 'Recording';
  if (source === 'browser') return 'Browser call';
  if (source === 'meeting' || !(source in LABELS)) return 'Meeting';
  return `${LABELS[source]} ${MEETING_APPS.has(source) ? 'meeting' : 'call'}`;
}
