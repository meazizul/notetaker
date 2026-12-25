import AskPanel from '../components/AskPanel.tsx';

export default function Ask() {
  return (
    <div className="page ask-page">
      <header className="page-head"><h1>Ask</h1></header>
      <AskPanel meetingId={null} variant="page" />
    </div>
  );
}
