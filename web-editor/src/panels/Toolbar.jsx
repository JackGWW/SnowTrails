import { useState } from 'react';
import { useStore } from '../state/store.js';
import { fetchDiff } from '../lib/api.js';

export default function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const selection = useStore((s) => s.selection);
  const dirty = useStore((s) => s.dirty);
  const undo = useStore((s) => s.undo);
  const save = useStore((s) => s.save);
  const history = useStore((s) => s.history);

  const [saving, setSaving] = useState(false);
  const [diffText, setDiffText] = useState(null);

  const handleSave = async () => {
    setSaving(true);
    try {
      const r = await save();
      if (!r.matches) console.warn('save written but readback differs');
    } catch (err) {
      alert(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const showDiff = async () => {
    const text = await fetchDiff();
    setDiffText(text || '(no diff)');
  };

  return (
    <header className="toolbar">
      <div className="tool-group">
        <ToolButton active={tool === 'select'} onClick={() => setTool('select')} hotkey="V">
          Select
        </ToolButton>
        <ToolButton active={tool === 'add-track'} onClick={() => setTool('add-track')} hotkey="T">
          + Track
        </ToolButton>
        <ToolButton
          active={tool === 'extend-track'}
          onClick={() => setTool('extend-track')}
          hotkey="E"
          disabled={selection?.type !== 'trail'}
          disabledTitle="Select a track to extend it"
        >
          Extend
        </ToolButton>
        <ToolButton active={tool === 'add-marker'} onClick={() => setTool('add-marker')} hotkey="M">
          + Marker
        </ToolButton>
      </div>

      <div className="title">
        <span>Trails.gpx</span>
        {dirty && <span className="dirty-dot" title="unsaved changes" />}
      </div>

      <div className="tool-group">
        <button onClick={undo} disabled={history.length === 0} title="Cmd+Z">
          Undo
        </button>
        <button onClick={showDiff}>View diff</button>
        <button onClick={handleSave} disabled={!dirty || saving} className="primary" title="Cmd+S">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {diffText !== null && (
        <DiffModal text={diffText} onClose={() => setDiffText(null)} />
      )}
    </header>
  );
}

function ToolButton({ active, onClick, children, hotkey, disabled, disabledTitle }) {
  const title = disabled && disabledTitle
    ? disabledTitle
    : hotkey
      ? `Hotkey: ${hotkey}`
      : undefined;
  return (
    <button
      className={active ? 'active' : ''}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {children}
    </button>
  );
}

function DiffModal({ text, onClose }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>git diff data/Trails.gpx</h3>
          <button onClick={onClose}>Close</button>
        </div>
        <pre className="diff">{text}</pre>
      </div>
    </div>
  );
}
