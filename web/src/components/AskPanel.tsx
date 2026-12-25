import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import { api, type Chat, type ChatMessage, type Skill } from '../api.ts';
import { formatShortDate } from '../format.ts';
import { CopyButton, Icon } from './ui.tsx';

type Props = { meetingId: string | null; variant: 'side' | 'page'; onClose?: () => void };

export default function AskPanel({ meetingId, variant, onClose }: Props) {
  const [params, setParams] = useSearchParams();
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [skills, setSkills] = useState<Skill[]>([]);
  const [history, setHistory] = useState<Chat[] | null>(null);
  const busy = streaming !== null;
  const scroller = useRef<HTMLDivElement>(null);
  const chatRef = useRef<string | null>(null);

  useEffect(() => { void api.skills().then(setSkills).catch(() => {}); }, []);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [messages, streaming]);

  const send = useCallback(async (content: string, skill: Skill | null = null) => {
    const text = content.trim();
    if ((!text && !skill) || chatRef.current === 'busy') return;
    setError(null);
    setHistory(null);
    const shown = skill ? `/${skill.slug}${text ? ` ${text}` : ''}` : text;
    setMessages((m) => [...m, { role: 'user', content: shown, createdAt: new Date().toISOString() }]);
    setStreaming('');
    setInput('');
    let answer = '';
    try {
      let id = chatId;
      if (!id) { id = (await api.createChat(meetingId)).id; setChatId(id); }
      await api.ask(id, text, skill?.slug ?? null, (delta) => { answer += delta; setStreaming(answer); });
      setMessages((m) => [...m, { role: 'assistant', content: answer, createdAt: new Date().toISOString() }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The assistant could not answer.');
    } finally {
      setStreaming(null);
    }
  }, [chatId, meetingId]);

  // A skill chosen on the Skills page arrives as ?skill=slug and runs once.
  const pending = params.get('skill');
  useEffect(() => {
    if (!pending || skills.length === 0) return;
    const skill = skills.find((s) => s.slug === pending);
    const next = new URLSearchParams(params);
    next.delete('skill');
    setParams(next, { replace: true });
    if (skill) void send('', skill);
  }, [pending, skills]); // eslint-disable-line react-hooks/exhaustive-deps

  const newChat = () => { setChatId(null); setMessages([]); setError(null); setHistory(null); };
  const openHistory = async () => { setHistory(history ? null : await api.chats(meetingId)); };
  const openChat = async (id: string) => {
    const chat = await api.chat(id);
    setChatId(chat.id);
    setMessages(chat.messages);
    setHistory(null);
    setError(null);
  };
  const removeChat = async (id: string) => {
    await api.deleteChat(id);
    if (id === chatId) newChat();
    setHistory(await api.chats(meetingId));
  };

  const quick = skills.filter((s) => (meetingId ? s.scope === 'meeting' : s.scope === 'all'));
  const empty = messages.length === 0 && !busy;

  return (
    <div className={`ask-panel ${variant}`}>
      <div className="ask-head">
        <div>
          <strong>Ask</strong>
          <span className="scope">{meetingId ? 'About this meeting' : 'About all your meetings'}</span>
        </div>
        <div className="ask-tools">
          <button type="button" className="icon-btn" title="Chat history" aria-label="Chat history" onClick={() => void openHistory()}><Icon name="history" size={17} /></button>
          <button type="button" className="icon-btn" title="New chat" aria-label="New chat" onClick={newChat}><Icon name="edit" size={17} /></button>
          {onClose && <button type="button" className="icon-btn" title="Hide panel" aria-label="Hide panel" onClick={onClose}><Icon name="panel" size={17} /></button>}
        </div>
      </div>

      <div className="ask-body" ref={scroller}>
        {history ? (
          <div className="history">
            <h4>Chat history</h4>
            {history.length === 0 ? <p className="muted small">No earlier chats here.</p> : history.map((c) => (
              <div key={c.id} className="history-item">
                <button type="button" onClick={() => void openChat(c.id)}><span>{c.title}</span><small>{formatShortDate(c.createdAt)}</small></button>
                <button type="button" className="icon-btn" title="Delete chat" aria-label="Delete chat" onClick={() => void removeChat(c.id)}><Icon name="trash" size={14} /></button>
              </div>
            ))}
          </div>
        ) : empty ? (
          <div className="quick">
            <p className="muted small">{meetingId ? 'Ask anything about this meeting, or start with one of these:' : 'Ask across everything you have recorded, or start with one of these:'}</p>
            {quick.map((s) => (
              <button key={s.id} type="button" className="quick-item" onClick={() => void send('', s)}>
                <span className="quick-icon"><Icon name="skills" size={15} /></span>
                <span><strong>{s.name}</strong><small>{s.description}</small></span>
              </button>
            ))}
            <Link to="/skills" className="small">All skills</Link>
          </div>
        ) : (
          <>
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                {m.role === 'assistant' ? (
                  <>
                    <div className="md"><Markdown>{m.content}</Markdown></div>
                    <CopyButton text={m.content} label="Copy answer" />
                  </>
                ) : m.content}
              </div>
            ))}
            {busy && <div className="msg assistant">{streaming ? <div className="md"><Markdown>{streaming}</Markdown></div> : <span className="typing"><i /><i /><i /></span>}</div>}
            {error && <div className="note error small" role="alert"><Icon name="alert" size={15} /> {error}</div>}
          </>
        )}
      </div>

      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <textarea
          value={input}
          rows={variant === 'page' ? 3 : 2}
          placeholder={meetingId ? 'Ask about this meeting…' : 'Ask about your meetings…'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }}
        />
        <button type="submit" className="send" disabled={busy || !input.trim()} aria-label="Send"><Icon name="send" size={17} /></button>
      </form>
      <p className="fine center">Answers come from AI and can be wrong. Check important details against the transcript.</p>
    </div>
  );
}
