export type MeetingStatus = 'queued' | 'transcribing' | 'analyzing' | 'ready' | 'failed';
export type Segment = { idx: number; speaker: string; start: number; end: number; text: string };
export type Speaker = { key: string; name: string; isOwner: boolean };
export type ActionItem = { text: string; owner: string | null; at: number | null };
export type KeyPoint = { title: string; at: number; text: string };
export type Chapter = { title: string; start: number; end: number; summary: string; sentiment: number };
export type Highlight = { at: number; text: string };
export type InterviewNotes = {
  strengths: string[];
  concerns: string[];
  questions: { question: string; at: number; answer: string }[];
  recommendation: string;
};
export type ReportContent = {
  title: string;
  summary: string;
  actionItems: ActionItem[];
  keyPoints: KeyPoint[];
  chapters: Chapter[];
  highlights: Highlight[];
  interview?: InterviewNotes;
  /** Names the AI inferred for speakers that had no name yet. */
  speakerNames?: { key: string; name: string }[];
};
export type SpeakerMetrics = {
  key: string;
  talkSeconds: number;
  share: number;
  words: number;
  wpm: number;
  fillers: number;
  fillerRate: number;
  questions: number;
  longestMonologue: number;
};
export type TimelinePoint = { minute: number; talk: Record<string, number>; sentiment: number | null };
export type Metrics = {
  duration: number;
  speakers: SpeakerMetrics[];
  timeline: TimelinePoint[];
  scores: { report: number; engagement: number; sentiment: number };
};
export type Template = 'recap' | 'interview';
export type MeetingSummary = {
  id: string;
  title: string;
  source: string;
  startedAt: string;
  endedAt: string;
  duration: number;
  status: MeetingStatus;
  error: string | null;
  score: number | null;
  speakers: Speaker[];
  folderIds: string[];
};
export type Meeting = MeetingSummary & {
  template: Template;
  report: ReportContent | null;
  metrics: Metrics | null;
  segments: Segment[];
  notes: string;
  warnings: string[];
};
export type Folder = { id: string; name: string; createdAt: string; reportCount: number };
export type Skill = { id: string; slug: string; name: string; description: string; prompt: string; scope: 'meeting' | 'all'; builtin: boolean };
export type Chat = { id: string; meetingId: string | null; title: string; createdAt: string };
export type ChatMessage = { role: 'user' | 'assistant'; content: string; createdAt: string };
export type Settings = { ownerName: string; model: string; language: string };
export type RawSegment = { start: number; end: number; text: string };
