import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type MeetingSummary, type Skill } from '../api.ts';
import { formatShortDate } from '../format.ts';
import { ConfirmDialog, ErrorNote, Icon, Menu } from '../components/ui.tsx';

type Draft = { id: string | null; name: string; description: string; prompt: string; scope: 'meeting' | 'all' };
const BLANK: Draft = { id: null, name: '', description: '', prompt: '', scope: 'meeting' };

export default function Skills() {
  const navigate = useNavigate();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [recent, setRecent] = useState<MeetingSummary[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Skill | null>(null);

  const load = () => api.skills().then(setSkills).catch((e: Error) => setError(e.message));
  useEffect(() => { void load(); void api.meetings().then((m) => setRecent(m.slice(0, 8))).catch(() => {}); }, []);

  const save = async () => {
    if (!draft) return;
    try {
      const fields = { name: draft.name, description: draft.description, prompt: draft.prompt, scope: draft.scope };
      if (draft.id) await api.updateSkill(draft.id, fields); else await api.createSkill(fields);
      setDraft(null);
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the skill.');
    }
  };

  const run = (skill: Skill) => (skill.scope === 'all' ? (
    <button type="button" className="btn small" onClick={() => navigate(`/ask?skill=${skill.slug}`)}>Run</button>
  ) : (
    <Menu className="btn small" align="right" label={<>Run <Icon name="down" size={13} /></>}>
      {(close) => (recent.length === 0 ? <div className="menu-note">Record or upload a meeting first.</div> : (
        <>
          <div className="menu-note">Run on a meeting:</div>
          {recent.map((m) => (
            <button key={m.id} type="button" className="menu-item" onClick={() => { close(); navigate(`/reports/${m.id}?skill=${skill.slug}`); }}>
              <span className="grow">{m.title}</span><small className="muted">{formatShortDate(m.startedAt)}</small>
            </button>
          ))}
        </>
      ))}
    </Menu>
  ));

  const card = (s: Skill) => (
    <div key={s.id} className="skill card">
      <div className="skill-main">
        <strong>{s.name}</strong>
        <code>/{s.slug}</code>
        <span className="tag neutral">{s.scope === 'all' ? 'All meetings' : 'One meeting'}</span>
        <p>{s.description || s.prompt}</p>
      </div>
      <div className="skill-actions">
        {!s.builtin && (
          <>
            <button type="button" className="icon-btn" title="Edit" aria-label={`Edit ${s.name}`} onClick={() => setDraft({ id: s.id, name: s.name, description: s.description, prompt: s.prompt, scope: s.scope })}><Icon name="edit" size={16} /></button>
            <button type="button" className="icon-btn" title="Delete" aria-label={`Delete ${s.name}`} onClick={() => setToDelete(s)}><Icon name="trash" size={16} /></button>
          </>
        )}
        {run(s)}
      </div>
    </div>
  );

  const own = skills.filter((s) => !s.builtin);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Skills</h1>
          <p className="muted">Saved instructions you can run on a meeting, or across all of them, in one click.</p>
        </div>
        <button type="button" className="btn primary" onClick={() => setDraft(BLANK)}><Icon name="plus" size={16} /> New skill</button>
      </header>
      <ErrorNote error={error} />

      {draft && (
        <form className="card form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h3>{draft.id ? 'Edit skill' : 'New skill'}</h3>
          <label>Name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Risk check" required autoFocus /></label>
          <label>Short description<input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What this skill gives you" /></label>
          <label>Instructions<textarea value={draft.prompt} rows={5} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} placeholder="List every risk raised in this meeting and who raised it." required /></label>
          <label>Runs on
            <select value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value as Draft['scope'] })}>
              <option value="meeting">One meeting</option>
              <option value="all">All meetings</option>
            </select>
          </label>
          <div className="edit-actions">
            <button type="button" className="btn" onClick={() => setDraft(null)}>Cancel</button>
            <button type="submit" className="btn primary">Save skill</button>
          </div>
        </form>
      )}

      {own.length > 0 && (
        <>
          <h2 className="group-title">Your skills</h2>
          <div className="skill-list">{own.map(card)}</div>
        </>
      )}
      <h2 className="group-title">Built in</h2>
      <div className="skill-list">{skills.filter((s) => s.builtin).map(card)}</div>

      {toDelete && (
        <ConfirmDialog
          title="Delete this skill?"
          message={`"${toDelete.name}" will be removed. This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setToDelete(null)}
          onConfirm={() => { const id = toDelete.id; setToDelete(null); void api.deleteSkill(id).then(load); }}
        />
      )}
    </div>
  );
}
