import { useState, useMemo } from 'react';
import { useStore } from '../state/store.js';

export default function TrailList() {
  const trails = useStore((s) => s.trails);
  const setSelection = useStore((s) => s.setSelection);
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? trails.filter((t) => t.name.toLowerCase().includes(q)) : trails;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [trails, filter]);

  return (
    <section className="trail-list panel-section">
      <h4>Trails ({trails.length})</h4>
      <input
        type="search"
        placeholder="Filter…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <ul>
        {filtered.map((t) => (
          <li key={t.id}>
            <button
              onClick={() => setSelection({ type: 'trail', id: t.id })}
              title={t.id}
            >
              <span className="dot" style={{ backgroundColor: t.color }} />
              {t.name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
