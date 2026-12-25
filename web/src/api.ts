import type { Chat, ChatMessage, Folder, Meeting, MeetingSummary, Settings, Skill, Speaker, Template } from '../../server/src/types.ts';

export type { Chat, ChatMessage, Folder, Meeting, MeetingSummary, Settings, Skill, Speaker, Template };
export type { ActionItem, Chapter, Highlight, KeyPoint, Metrics, Segment, SpeakerMetrics } from '../../server/src/types.ts';

export type Status = {
  dataDir: string;
  queue: number;
  recorder: { running: boolean; state: string | null; since: string | null };
  tools: { ffmpeg: boolean; whisper: boolean; whisperModel: boolean; claude: boolean };
};
export type CoachingMeeting = { id: string; title: string; startedAt: string; talkSeconds: number; wpm: number; fillerRate: number; questions: number; talkShare: number };
export type Coaching = { averages: { wpm: number; fillerRate: number; questionsPerMeeting: number; talkShare: number }; meetings: CoachingMeeting[] };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try { message = (await res.json()).error ?? message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

const body = (method: string, data: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return q.toString();
};

export const api = {
  meetings: (params: { tab?: string; q?: string; from?: string; to?: string; source?: string; folder?: string } = {}) => request<MeetingSummary[]>(`/meetings?${query(params)}`),
  meeting: (id: string) => request<Meeting>(`/meetings/${id}`),
  patchMeeting: (id: string, patch: { title?: string; notes?: string; summary?: string }) => request<Meeting>(`/meetings/${id}`, body('PATCH', patch)),
  deleteMeeting: (id: string) => request<{ ok: true }>(`/meetings/${id}`, { method: 'DELETE' }),
  retry: (id: string) => request<{ ok: true }>(`/meetings/${id}/retry`, { method: 'POST' }),
  retranscribe: (id: string) => request<{ ok: true }>(`/meetings/${id}/retranscribe`, { method: 'POST' }),
  regenerate: (id: string, template: Template) => request<{ ok: true }>(`/meetings/${id}/regenerate`, body('POST', { template })),
  renameSpeaker: (id: string, key: string, name: string) => request<Speaker[]>(`/meetings/${id}/speakers/${key}`, body('PUT', { name })),
  setFolders: (id: string, folderIds: string[]) => request<string[]>(`/meetings/${id}/folders`, body('PUT', { folderIds })),
  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ id: string }>('/upload', { method: 'POST', body: form });
  },
  exportUrl: (id: string, format: 'md' | 'txt') => `/api/meetings/${id}/export?format=${format}`,
  audioUrl: (id: string) => `/api/meetings/${id}/audio`,

  folders: () => request<Folder[]>('/folders'),
  createFolder: (name: string) => request<Folder>('/folders', body('POST', { name })),
  renameFolder: (id: string, name: string) => request<{ ok: true }>(`/folders/${id}`, body('PATCH', { name })),
  deleteFolder: (id: string) => request<{ ok: true }>(`/folders/${id}`, { method: 'DELETE' }),

  skills: () => request<Skill[]>('/skills'),
  createSkill: (s: { name: string; description: string; prompt: string; scope: string }) => request<Skill>('/skills', body('POST', s)),
  updateSkill: (id: string, s: { name?: string; description?: string; prompt?: string; scope?: string }) => request<Skill>(`/skills/${id}`, body('PATCH', s)),
  deleteSkill: (id: string) => request<{ ok: true }>(`/skills/${id}`, { method: 'DELETE' }),

  chats: (meetingId: string | null) => request<Chat[]>(`/chats?${query({ meetingId: meetingId ?? undefined })}`),
  chat: (id: string) => request<Chat & { messages: ChatMessage[] }>(`/chats/${id}`),
  createChat: (meetingId: string | null) => request<Chat>('/chats', body('POST', { meetingId })),
  deleteChat: (id: string) => request<{ ok: true }>(`/chats/${id}`, { method: 'DELETE' }),

  /** Sends a question and calls onDelta as the answer streams in. Resolves when the answer is complete. */
  async ask(chatId: string, content: string, skill: string | null, onDelta: (text: string) => void): Promise<void> {
    const res = await fetch(`/api/chats/${chatId}/messages`, body('POST', { content, skill: skill ?? undefined }));
    if (!res.ok || !res.body) {
      let message = `Request failed (${res.status})`;
      try { message = (await res.json()).error ?? message; } catch { /* not JSON */ }
      throw new Error(message);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const events = pending.split('\n\n');
      pending = events.pop() ?? '';
      for (const event of events) {
        for (const line of event.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          const data = JSON.parse(line.slice(6)) as { delta?: string; done?: boolean; error?: string };
          if (data.error) throw new Error(data.error);
          if (data.delta) onDelta(data.delta);
        }
      }
    }
  },

  coaching: (from?: string) => request<Coaching>(`/coaching?${query({ from })}`),
  settings: () => request<Settings>('/settings'),
  putSettings: (s: Partial<Settings>) => request<Settings>('/settings', body('PUT', s)),
  status: () => request<Status>('/status'),
};
