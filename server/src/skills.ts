import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import type { Skill } from './types.ts';

type Builtin = Omit<Skill, 'id' | 'builtin'>;

export const BUILTIN_SKILLS: Builtin[] = [
  { slug: 'tldr', name: 'TL;DR', scope: 'meeting', description: 'A short summary of a meeting that I can paste and share',
    prompt: 'Write a TL;DR of this meeting that can be pasted into a message: one opening sentence, then 3 to 5 bullets with the decisions and outcomes, then next steps with owners. No preamble.' },
  { slug: 'follow-up-email', name: 'Follow-up Email', scope: 'meeting', description: 'Draft a follow-up email with the decisions and next steps from a meeting',
    prompt: 'Draft a follow-up email from me to the other participants of this meeting. Include a subject line, a one-line thank you, the decisions made, and the next steps with owners and dates. Keep it short and friendly, ready to send.' },
  { slug: 'detailed-notes', name: 'Detailed Notes', scope: 'meeting', description: 'Write detailed, section-by-section notes for a meeting',
    prompt: 'Write detailed notes for this meeting, section by section in the order things were discussed. Under each section heading, give the points made, who made them, and the time. End with decisions and open questions.' },
  { slug: 'my-todos', name: 'My To-dos', scope: 'all', description: 'List the action items assigned to me, deduplicated and with the context behind each',
    prompt: 'List the action items that are mine (the owner\'s), across the meetings provided. Remove duplicates, group by meeting, and for each give the due date if one was mentioned and one line of context.' },
  { slug: 'weekly-recap', name: 'Weekly Recap', scope: 'all', description: 'Summarize my meetings from the last 7 days',
    prompt: 'Summarize my meetings from the last 7 days (use the meeting dates and today\'s date). For each meeting give one or two lines, then a combined list of decisions, and a combined list of open action items with owners. If there were no meetings in the last 7 days, say so.' },
  { slug: 'interview-writeup', name: 'Interview Writeup', scope: 'meeting', description: 'A structured write-up of an interview I conducted',
    prompt: 'Write an interview write-up for this meeting, in which I interviewed a candidate. Sections: candidate and role, background, strengths with evidence from what they said, concerns or gaps, notable answers (question, then a faithful summary of the answer, with times), logistics mentioned (notice period, location, compensation), and suggested follow-up questions for the next round. Report what was said; give your overall impression as an impression for me to weigh, not a hiring decision.' },
  { slug: 'sharper-questions', name: 'Sharper Questions', scope: 'meeting', description: 'Deeper, more incisive questions I could have asked in a meeting',
    prompt: 'Looking at the questions I asked in this meeting, suggest 5 to 8 sharper questions I could have asked. For each, point to the moment it would have fit and what it would have uncovered.' },
  { slug: 'blind-spots', name: 'Blind Spots', scope: 'meeting', description: 'Risks, gaps, and concerns nobody raised',
    prompt: 'Identify risks, gaps and concerns that nobody raised in this meeting but that follow from what was discussed. For each, say what in the conversation makes it relevant. Do not invent facts.' },
  { slug: 'since-last-time', name: 'Since Last Time', scope: 'meeting', description: 'What changed between an earlier meeting and this one',
    prompt: 'Compare this meeting with the earlier meetings listed. What changed since last time: decisions reversed or confirmed, action items completed or still open, and new topics. If no earlier meeting is related, say so.' },
  { slug: 'leadership-coach', name: 'Leadership Coach', scope: 'meeting', description: 'Coaching on how I ran and showed up in a meeting',
    prompt: 'Coach me on how I ran and showed up in this meeting. Use specific moments with times: what I did well, where I talked too much or cut someone off, how clear my questions were, and two concrete things to try next time. Be direct and kind.' },
];

type Row = Record<string, any>;
const toSkill = (r: Row): Skill => ({ id: r.id, slug: r.slug, name: r.name, description: r.description, prompt: r.prompt, scope: r.scope, builtin: r.builtin === 1 });

export const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Adds the built-in skills that are not in the database yet. */
export function seedSkills(db: Db): void {
  const insert = db.prepare('INSERT OR IGNORE INTO skills (id, slug, name, description, prompt, scope, builtin) VALUES (?, ?, ?, ?, ?, ?, 1)');
  for (const s of BUILTIN_SKILLS) insert.run(randomUUID(), s.slug, s.name, s.description, s.prompt, s.scope);
}

export function listSkills(db: Db): Skill[] {
  return (db.prepare('SELECT * FROM skills ORDER BY builtin DESC, name COLLATE NOCASE').all() as Row[]).map(toSkill);
}

export function getSkillBySlug(db: Db, slug: string): Skill | null {
  const r = db.prepare('SELECT * FROM skills WHERE slug = ?').get(slug) as Row | undefined;
  return r ? toSkill(r) : null;
}

export function getSkill(db: Db, id: string): Skill | null {
  const r = db.prepare('SELECT * FROM skills WHERE id = ?').get(id) as Row | undefined;
  return r ? toSkill(r) : null;
}

export function createSkill(db: Db, s: { name: string; description: string; prompt: string; scope: 'meeting' | 'all' }): Skill {
  const skill: Skill = { id: randomUUID(), slug: slugify(s.name), ...s, builtin: false };
  db.prepare('INSERT INTO skills (id, slug, name, description, prompt, scope, builtin) VALUES (?, ?, ?, ?, ?, ?, 0)')
    .run(skill.id, skill.slug, skill.name, skill.description, skill.prompt, skill.scope);
  return skill;
}

export function updateSkill(db: Db, id: string, patch: Partial<Pick<Skill, 'name' | 'description' | 'prompt' | 'scope'>>): void {
  for (const key of ['name', 'description', 'prompt', 'scope'] as const) {
    if (typeof patch[key] === 'string') db.prepare(`UPDATE skills SET ${key} = ? WHERE id = ?`).run(patch[key]!, id);
  }
}

export function deleteSkill(db: Db, id: string): void {
  db.prepare('DELETE FROM skills WHERE id = ?').run(id);
}
