import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Folder } from '../api.ts';
import { formatDate } from '../format.ts';
import { ConfirmDialog, Empty, ErrorNote, Icon } from '../components/ui.tsx';

export default function Folders() {
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [toDelete, setToDelete] = useState<Folder | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => api.folders().then(setFolders).catch((e: Error) => setError(e.message));
  useEffect(() => { void load(); }, []);
  const run = (p: Promise<unknown>) => p.then(() => { setError(null); return load(); }).catch((e: Error) => setError(e.message));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Folders</h1>
          <p className="muted">Group related reports, such as all the interviews for one role.</p>
        </div>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { void run(api.createFolder(name.trim())); setName(''); } }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New folder name" aria-label="New folder name" />
          <button type="submit" className="btn primary" disabled={!name.trim()}><Icon name="plus" size={16} /> New folder</button>
        </form>
      </header>
      <ErrorNote error={error} />

      {folders === null ? null : folders.length === 0 ? (
        <Empty title="No folders yet">Create a folder, then add reports to it from the Reports page.</Empty>
      ) : (
        <div className="table">
          <div className="row head folders"><span>Folder</span><span>Reports</span><span>Created</span><span /></div>
          {folders.map((f) => (
            <div key={f.id} className="row folders">
              {renaming?.id === f.id ? (
                <input
                  className="speaker-input"
                  value={renaming.name}
                  autoFocus
                  aria-label="Folder name"
                  onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
                  onBlur={() => { if (renaming.name.trim() && renaming.name.trim() !== f.name) void run(api.renameFolder(f.id, renaming.name.trim())); setRenaming(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }}
                />
              ) : (
                <Link to={`/reports?folder=${f.id}`} className="report-title"><Icon name="folder" size={16} /> {f.name}</Link>
              )}
              <span>{f.reportCount}</span>
              <span className="muted">{formatDate(f.createdAt)}</span>
              <span className="row-actions">
                <button type="button" className="icon-btn" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => setRenaming({ id: f.id, name: f.name })}><Icon name="edit" size={16} /></button>
                <button type="button" className="icon-btn" title="Delete" aria-label={`Delete ${f.name}`} onClick={() => setToDelete(f)}><Icon name="trash" size={16} /></button>
              </span>
            </div>
          ))}
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title="Delete this folder?"
          message={`"${toDelete.name}" will be removed. The ${toDelete.reportCount} report${toDelete.reportCount === 1 ? '' : 's'} in it will be kept.`}
          confirmLabel="Delete folder"
          onCancel={() => setToDelete(null)}
          onConfirm={() => { const id = toDelete.id; setToDelete(null); void run(api.deleteFolder(id)); }}
        />
      )}
    </div>
  );
}
