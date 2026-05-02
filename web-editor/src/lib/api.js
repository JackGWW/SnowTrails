export async function fetchMaster() {
  const res = await fetch('/api/master');
  if (!res.ok) throw new Error(`fetchMaster failed: ${res.status}`);
  return res.text();
}

export async function saveMaster(xml) {
  const res = await fetch('/api/master', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/gpx+xml' },
    body: xml,
  });
  if (!res.ok) throw new Error(`saveMaster failed: ${res.status}`);
  return res.json();
}

export async function fetchRecordings() {
  const res = await fetch('/api/recordings');
  if (!res.ok) throw new Error(`fetchRecordings failed: ${res.status}`);
  return res.json();
}

export async function saveDraft(xml) {
  await fetch('/api/draft', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/gpx+xml' },
    body: xml,
  });
}

export async function fetchDraft() {
  const res = await fetch('/api/draft');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`fetchDraft failed: ${res.status}`);
  return res.text();
}

export async function clearDraft() {
  await fetch('/api/draft', { method: 'DELETE' });
}

export async function fetchDiff() {
  const res = await fetch('/api/diff');
  if (!res.ok) throw new Error(`fetchDiff failed: ${res.status}`);
  return res.text();
}
