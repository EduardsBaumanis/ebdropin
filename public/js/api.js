async function readJson(res) {
  try { return await res.json(); } catch { return {}; }
}

export async function getCalendar({ fresh = false } = {}) {
  const res = await fetch(fresh ? '/api/calendar?fresh=1' : '/api/calendar');
  if (!res.ok) throw new Error(`calendar ${res.status}`);
  return res.json();
}

export async function createBooking(body) {
  const res = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await readJson(res) };
}

export async function getStatus(id) {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/status`);
  return { status: res.status, body: await readJson(res) };
}
