// Tiny JSON-file store for the outreach pipeline. Good enough for one user;
// swap for SQLite/Postgres when there are many users (see README).
const fs = require('fs');
const path = require('path');
const FILE = process.env.STORE_FILE || path.join(__dirname, '..', 'data', 'outreach.json');

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}
function save(db) { fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); }

function all() { return Object.values(load()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')); }

function upsert(personId, patch) {
  const db = load();
  const now = new Date().toISOString();
  const cur = db[personId] || { personId, status: 'Drafted', history: [], createdAt: now };
  const next = { ...cur, ...patch, updatedAt: now };
  if (patch.status && patch.status !== cur.status) next.history = [...(cur.history || []), { at: now, status: patch.status }];
  if (patch.status === 'Sent' && !patch.followUpOn) {
    const d = new Date(); d.setDate(d.getDate() + 5); next.followUpOn = d.toISOString().slice(0, 10);
  }
  db[personId] = next;
  save(db);
  return next;
}

function remove(personId) { const db = load(); delete db[personId]; save(db); }

module.exports = { all, upsert, remove };
