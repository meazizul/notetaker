import { useEffect, useState } from 'react';
import { api, type Settings as SettingsData, type Status } from '../api.ts';
import { ErrorNote, Icon } from '../components/ui.tsx';

const LANGUAGES: [string, string][] = [
  ['auto', 'Detect automatically'], ['en', 'English'], ['bn', 'Bengali'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['ar', 'Arabic'],
  ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'],
];
const MODELS: [string, string][] = [['sonnet', 'Sonnet (balanced, the default)'], ['opus', 'Opus (most thorough, slower)'], ['haiku', 'Haiku (fastest)']];

function Check({ ok, label, help }: { ok: boolean; label: string; help: string }) {
  return (
    <li className={ok ? 'ok' : 'missing'}>
      <Icon name={ok ? 'check' : 'alert'} size={16} />
      <span><strong>{label}</strong>{!ok && <small>{help}</small>}</span>
    </li>
  );
}

export default function Settings() {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.settings().then(setSettings).catch((e: Error) => setError(e.message));
    api.status().then(setStatus).catch(() => {});
  }, []);

  const save = async (patch: Partial<SettingsData>) => {
    try {
      setSettings(await api.putSettings(patch));
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  return (
    <div className="page narrow">
      <header className="page-head"><h1>Settings</h1>{saved && <span className="tag good">Saved</span>}</header>
      <ErrorNote error={error} />

      {settings && (
        <div className="card form">
          <label>Your name
            <input defaultValue={settings.ownerName === 'You' ? '' : settings.ownerName} placeholder="Shown as the speaker for your microphone" onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== settings.ownerName) void save({ ownerName: e.target.value.trim() }); }} />
            <small>Used for new recordings. Existing reports keep the name they have.</small>
          </label>
          <label>Spoken language
            <select value={settings.language} onChange={(e) => void save({ language: e.target.value })}>
              {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label>AI model for reports and Ask
            <select value={settings.model} onChange={(e) => void save({ model: e.target.value })}>
              {MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
      )}

      {status && (
        <>
          <h2 className="group-title">Recorder</h2>
          <div className="card">
            <p>
              {status.recorder.running
                ? status.recorder.state === 'recording' ? 'The recorder is running and recording a meeting right now.' : 'The recorder is running and will start when a meeting begins.'
                : 'The recorder is not running. Open "Notetaker Recorder" to record meetings automatically. You can still upload recordings from the Reports page.'}
            </p>
            <p className="fine">Nobody else in the call is told that you are recording. Let people know before you record them.</p>
          </div>

          <h2 className="group-title">What this Mac needs</h2>
          <div className="card">
            <ul className="checks">
              <Check ok={status.tools.ffmpeg} label="ffmpeg (audio conversion)" help="Install with: brew install ffmpeg" />
              <Check ok={status.tools.whisper} label="whisper-cli (speech to text)" help="Install with: brew install whisper-cpp" />
              <Check ok={status.tools.whisperModel} label="Whisper speech model" help="The model file ggml-large-v3-turbo.bin was not found in ~/.cache/whisper-cpp" />
              <Check ok={status.tools.claude} label="Claude Code (summaries and Ask)" help="Install Claude Code and sign in" />
            </ul>
          </div>

          <h2 className="group-title">Your data</h2>
          <div className="card">
            <p>Recordings, transcripts and reports are stored on this Mac in:</p>
            <code className="path">{status.dataDir}</code>
            <p className="fine">Transcription runs on this Mac. To write reports and answer questions, transcript text is sent to Claude through your Claude Code sign-in.</p>
          </div>
        </>
      )}
    </div>
  );
}
