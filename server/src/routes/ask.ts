import type { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDeps } from '../app.ts';
import { bad, readJson } from '../app.ts';
import { addMessage, buildPrompt, createChat, deleteChat, getChat, listChats, setChatTitle } from '../ask.ts';
import { getSkillBySlug } from '../skills.ts';
import { getSettings, meetingExists } from '../store.ts';

export function askRoutes(app: Hono, { db, ai }: AppDeps): void {
  app.get('/api/chats', (c) => c.json(listChats(db, c.req.query('meetingId') || null)));

  app.post('/api/chats', async (c) => {
    const { meetingId } = await readJson(c);
    if (meetingId && !meetingExists(db, String(meetingId))) return c.json({ error: 'Meeting not found' }, 404);
    return c.json(createChat(db, meetingId ? String(meetingId) : null));
  });

  app.get('/api/chats/:id', (c) => {
    const chat = getChat(db, c.req.param('id'));
    return chat ? c.json(chat) : c.json({ error: 'Chat not found' }, 404);
  });

  app.delete('/api/chats/:id', (c) => (deleteChat(db, c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'Chat not found' }, 404)));

  app.post('/api/chats/:id/messages', async (c) => {
    const chat = getChat(db, c.req.param('id'));
    if (!chat) return c.json({ error: 'Chat not found' }, 404);
    const body = await readJson(c);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const skill = body.skill ? getSkillBySlug(db, String(body.skill)) : null;
    if (body.skill && !skill) return bad(c, 'Unknown skill.');
    if (!content && !skill) return bad(c, 'Type a question first.');

    const shown = skill ? `/${skill.slug}${content ? ` ${content}` : ''}` : content;
    const { system, prompt } = buildPrompt(db, { meetingId: chat.meetingId, history: chat.messages, content, skill });
    addMessage(db, chat.id, 'user', shown);
    if (chat.messages.length === 0) setChatTitle(db, chat.id, skill && !content ? skill.name : content);

    return streamSSE(c, async (stream) => {
      let sending: Promise<unknown> = Promise.resolve();
      const send = (data: object) => { sending = sending.then(() => stream.writeSSE({ data: JSON.stringify(data) })); return sending; };
      try {
        const answer = await ai.stream({ system, prompt, model: getSettings(db).model }, (delta) => { void send({ delta }); });
        addMessage(db, chat.id, 'assistant', answer);
        await send({ done: true });
      } catch (e) {
        await send({ error: e instanceof Error ? e.message : 'The assistant could not answer.' });
      }
    });
  });
}
