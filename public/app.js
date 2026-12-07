// Warmline frontend: plain JavaScript, no build step.
// Flow: landing -> 6-step onboarding (role, level, cities, interests, CV, facts check) -> People -> Emails -> Tracker
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (url, opts = {}) => {
  const r = await fetch(url, opts.body && !(opts.body instanceof FormData)
    ? { ...opts, headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts.body) } : opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const store = { // browser storage can be unavailable; never let it break the app
  get(k) { try { return JSON.parse(localStorage.getItem('wl.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('wl.' + k, JSON.stringify(v)); } catch { } }
};
function toast(html, ms = 4000) { const t = $('#toast'); t.innerHTML = html; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }

// ---------- state (saved in the browser so a refresh never loses work) ----------
const S = {
  config: {}, answers: store.get('answers') || { role: 'software', level: 'student', cities: [], interests: [] },
  profile: store.get('profile'), lists: store.get('lists') || { all: [], founder: [], talent: [] }, kind: 'all',
  selected: new Set(store.get('selected') || []), drafts: store.get('drafts') || {}, emails: {},
  view: store.get('view') || 'landing'
};
function save() {
  store.set('answers', S.answers); store.set('profile', S.profile); store.set('lists', S.lists);
  store.set('selected', [...S.selected]); store.set('drafts', S.drafts); store.set('view', S.view);
}
const byId = id => S.lists.all.find(p => p.id === id) || S.lists.founder.find(p => p.id === id) || S.lists.talent.find(p => p.id === id);

const COLORS = ['#ff5a36', '#127a53', '#5b45c9', '#1f5fa8', '#b4234d', '#8a5a00', '#0e7490', '#7c2d12'];
const color = s => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = n => n.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();

// ---------- views ----------
function show(view) {
  S.view = view; save();
  $$('.view').forEach(v => v.classList.add('hidden'));
  $('#v-' + view).classList.remove('hidden');
  const inApp = ['profile', 'people', 'emails', 'tracker'].includes(view);
  $('#appTabs').classList.toggle('hidden', !inApp || !S.profile);
  $$('#appTabs button').forEach(b => b.classList.toggle('on', b.dataset.view === view));
  if (view === 'profile') { renderFacts(); renderTune(); }
  if (view === 'people') renderPeople();
  if (view === 'emails') renderDrafts();
  if (view === 'tracker') loadTracker();
  window.scrollTo(0, 0);
}
$('#appTabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.view === 'emails' && !S.selected.size) return toast('Pick at least one person first. Tap "+ Add" on a card.');
  show(b.dataset.view);
};
$('#homeLink').onclick = e => { e.preventDefault(); show('landing'); };
addEventListener('scroll', () => $('.top').classList.toggle('scrolled', scrollY > 4));

// ---------- landing: drop a CV into the envelope ----------
const SAMPLE_CV = `Alex Demo
alex.demo@example.com | github.com/alex-demo
EDUCATION
B.Tech Computer Science, IIT Kharagpur (2026)
EXPERIENCE
Software Engineering Intern, Flipkart
Built React and Node.js features for seller tools.
PROJECTS
Campus food-ordering app used by 600 students
SKILLS
React, Node.js, TypeScript, Flutter, Python, SQL, Figma`;
['dragover', 'dragenter'].forEach(ev => $('#drop').addEventListener(ev, e => { e.preventDefault(); $('#drop').classList.add('over'); }));
$('#drop').addEventListener('dragleave', () => $('#drop').classList.remove('over'));
$('#drop').addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); if (e.dataTransfer.files[0]) { $('#cvFile').files = e.dataTransfer.files; fileChosen(); } });
$('#cvFile').onchange = fileChosen; // the drop box is a <label>, so one click opens the picker once
function fileChosen() {
  const f = $('#cvFile').files[0];
  $('#dropText').innerHTML = f ? `<b>${esc(f.name)}</b><small>reading…</small>` : '<b>Drop your CV here</b><small>PDF · read only on this server</small>';
  $('#drop').classList.toggle('has', !!f);
  if (f) extract({ file: f });   // no extra button: dropping the CV is the start
}
$('#pasteToggle').onclick = () => $('#pasteBox').classList.toggle('hidden');
$('#pasteRead').onclick = () => $('#cvText').value.trim() ? extract({ text: $('#cvText').value }) : toast('Paste your CV text first.');
$('#demoBtn').onclick = () => { $('#cvText').value = SAMPLE_CV; extract({ text: SAMPLE_CV, demo: true }); };

async function extract({ file, text, demo }) {
  const fd = new FormData();
  if (file) fd.append('cv', file); else fd.append('cvText', text);
  fd.append('answers', JSON.stringify(demo ? { name: 'Alex Demo', highlight: 'I built a campus food-ordering app used by 600 students', lookingFor: 'Software engineer' } : {}));
  toast('<span class="spinner"></span> Reading your CV…', 20000);
  try {
    const { profile, chars } = await api('/api/profile/extract', { method: 'POST', body: fd });
    if (file && !chars) { fileChosenReset(); return toast('Could not read text from this PDF (it may be a scanned image). Use "paste text instead".', 9000); }
    if (profile.name && profile.name === profile.name.toUpperCase()) profile.name = profile.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    S.profile = profile; S.lists = { all: [], founder: [], talent: [] }; S.selected.clear(); S.drafts = {};
    // sensible starting answers, guessed from the CV; the user changes them in one sentence
    S.answers = { level: 'student', role: guessRole(profile), cities: profile.cities.slice(0, 3), interests: profile.interests.slice(0, 3) };
    if (!S.answers.cities.length) S.answers.cities = ['Bengaluru', 'Remote'];
    if (!S.answers.interests.length) S.answers.interests = ['consumer', 'b2b saas'];
    save(); toast(`✓ Read ${chars} characters. Check your passport.`); show('profile');
  } catch (e) { fileChosenReset(); toast('Could not read the CV: ' + esc(e.message)); }
}
function fileChosenReset() { $('#cvFile').value = ''; $('#dropText').innerHTML = '<b>Drop your CV here</b><small>PDF · read only on this server</small>'; $('#drop').classList.remove('has'); }
function guessRole(p) {
  const sk = (p.skills || []).join(' ').toLowerCase();
  if (/figma|ui design|ux|prototyp/.test(sk) && !/react|node|python|java|flutter/.test(sk)) return 'design';
  if (/machine learning|data analysis/.test(sk) && !/react|node|flutter/.test(sk)) return 'data';
  return 'software';
}

// ---------- profile: passport of facts + one-sentence search ----------
const FACT_GROUPS = [['education', '🎓', 'Studied at'], ['companies', '🏢', 'Worked at'], ['skills', '🛠️', 'Works with'], ['interests', '💡', 'Cares about'], ['cities', '📍', 'Based around']];
function renderFacts() {
  const p = S.profile; if (!p) return;
  $('#facts').innerHTML = `
    <div class="pp-head"><div class="pp-photo">${esc(initials(p.name || '?'))}</div>
      <div class="pp-id"><span class="mini" style="margin:0">Holder</span><input class="pp-name" data-f="name" value="${esc(p.name)}" placeholder="Your name"/>
      <input data-f="roleWanted" value="${esc(p.roleWanted)}" placeholder="Role you want, e.g. Software engineer"/></div>
      <div class="pp-seal">WARMLINE<br/>VERIFIED<br/>BY YOU</div></div>
    <label class="pp-proud"><span class="mini">In your own words (goes in every email)</span>
      <input data-f="highlight" value="${esc(p.highlight)}" placeholder="e.g. I shipped an app used by 600 students"/></label>
    <label class="pp-proud"><span class="mini">Link</span><input data-f="link" value="${esc((p.links || [])[0] || '')}" placeholder="GitHub, portfolio or LinkedIn"/></label>
    ${FACT_GROUPS.map(([k, emo, label]) => `<div class="pp-row"><span class="pp-label">${emo} ${label}</span><div class="chips">
      ${(p[k] || []).map((v, i) => `<span class="pstamp">${esc(v)}<button data-rm="${k}" data-i="${i}" aria-label="Remove ${esc(v)}">×</button></span>`).join('')}
      <input class="addchip" data-add="${k}" placeholder="+ add" /></div></div>`).join('')}`;
}
$('#facts').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; S.profile[b.dataset.rm].splice(+b.dataset.i, 1); save(); renderFacts(); });
$('#facts').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.dataset.add) return;
  const k = e.target.dataset.add, v = e.target.value.trim(); if (!v) return;
  S.profile[k] = [...new Set([...(S.profile[k] || []), k === 'interests' ? v.toLowerCase() : v])];
  save(); renderFacts(); document.querySelector(`[data-add="${k}"]`).focus();
});
$('#facts').addEventListener('change', e => {
  const f = e.target.dataset.f; if (!f) return;
  if (f === 'link') S.profile.links = e.target.value ? [e.target.value] : []; else S.profile[f] = e.target.value;
  save(); if (f === 'name') renderFacts();
});

const PLACES = ['Bengaluru', 'Hyderabad', 'Mumbai', 'Delhi', 'Gurugram', 'Noida', 'Pune', 'Chennai', 'Remote'];
const SPACES = [['fintech', '💳'], ['edtech', '📚'], ['developer tools', '🛠️'], ['ai', '🤖'], ['consumer', '📱'], ['e-commerce', '🛍️'], ['health', '🩺'],
  ['hr tech', '🧑‍💼'], ['mobility', '🛵'], ['food delivery', '🍜'], ['b2b saas', '🏢'], ['logistics', '📦'], ['gaming', '🎮'], ['security', '🔐']];
const SPACE_LABEL = { ai: 'AI', 'b2b saas': 'B2B SaaS', 'hr tech': 'HR tech', 'developer tools': 'dev tools', 'food delivery': 'food', 'e-commerce': 'e-commerce' };
function renderTune() {
  const A = S.answers;
  $('#tLevel').value = A.level || 'student'; $('#tRole').value = A.role || 'software';
  const inline = (arr, label) => arr.length ? arr.map(v => `<span class="ichip">${esc(label(v))}</span>`).join(' ') : '<span class="ichip empty">pick below</span>';
  $('#tCities').innerHTML = inline(A.cities, v => v);
  $('#tInterests').innerHTML = inline(A.interests, v => SPACE_LABEL[v] || v);
  document.querySelector('[data-pick=cities]').innerHTML = PLACES.map(c => `<button class="${A.cities.includes(c) ? 'on' : ''}" data-v="${c}">${c === 'Remote' ? '🌏 ' : ''}${c}</button>`).join('');
  document.querySelector('[data-pick=interests]').innerHTML = SPACES.map(([v, e]) => `<button class="${A.interests.includes(v) ? 'on' : ''}" data-v="${v}">${e} ${SPACE_LABEL[v] || v}</button>`).join('');
}
$('#tLevel').onchange = e => { S.answers.level = e.target.value; save(); };
$('#tRole').onchange = e => { S.answers.role = e.target.value; save(); };
document.querySelector('.pickers').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const key = b.parentElement.dataset.pick, set = new Set(S.answers[key]);
  if (set.has(b.dataset.v)) set.delete(b.dataset.v);
  else if (key === 'interests' && set.size >= 4) return toast('Pick up to 4 spaces.');
  else set.add(b.dataset.v);
  S.answers[key] = [...set]; save(); renderTune();
});
$('#findBtn').onclick = async () => {
  if (!S.answers.cities.length || !S.answers.interests.length) return toast('Pick at least one place and one space.');
  // the sentence answers are facts the user gave directly: they go into the profile used for matching
  Object.assign(S.profile, { role: S.answers.role, level: S.answers.level, cities: [...S.answers.cities], interests: [...new Set([...S.answers.interests, ...S.profile.interests.filter(i => !SPACES.some(([v]) => v === i))])] });
  const btn = $('#findBtn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Finding your people…';
  try { S.lists = await api('/api/match', { method: 'POST', body: { profile: S.profile } }); S.kind = 'all'; save(); show('people'); }
  catch (e) { toast('Matching failed: ' + esc(e.message)); }
  btn.disabled = false; btn.textContent = 'Find my people →';
};

// ---------- people ----------
// Each reason becomes a sticker; the emoji and colour say what kind of connection it is
function shortReason(r) {
  return r.replace(/^You both studied at /, 'Both ').replace(/^You both worked at /, 'Both ex-').replace(/^Both from the (\w+) system/, '$1 alum')
    .replace(/^Builds in (.*), which you care about/, '$1').replace(/^Your skills fit their (.*) work/, '$1 fit').replace(/^Based in (.*), a city.*/, '$1')
    .replace(/^Active hiring team \((\d+) recruiters listed\)/, 'Hiring · $1 recruiters').replace(/^Works in hiring.*/, 'Screens candidates')
    .replace(/^Hands-on recruiter.*/, 'Likely to reply').replace(/^Recruits for tech and product roles/, 'Tech recruiter')
    .replace(/^Handles campus and early-career hiring/, 'Campus hiring').replace(/^CTO: closest.*/, 'CTO');
}
function reasonTag(r, i, short) {
  const map = [[/studied/, '🎓', 'mint'], [/worked at/, '🏢', 'mint'], [/system/, '🎓', 'sky'], [/Builds in/, '💡', 'lilac'], [/skills fit/, '🛠️', 'sky'],
    [/Based in/, '📍', 'plain'], [/Active hiring/, '🔥', 'rose'], [/campus|early-career/, '🎒', 'sun'], [/Hands-on/, '👋', 'sun'],
    [/Works in hiring/, '🤝', 'sun'], [/tech and product/, '💻', 'sky'], [/CTO/, '⚙️', 'sky'], [/leadership/, '🧭', 'sun']];
  const [, emo, cls] = map.find(([re]) => re.test(r)) || [, '✨', 'plain'];
  return `<span class="tag ${cls} ${i % 2 ? 'tilt-r' : 'tilt-l'}" title="${esc(r)}">${emo} ${esc(short ? shortReason(r) : r)}</span>`;
}
function renderPeople() {
  const list = S.lists[S.kind] || [];
  const q = $('#search').value.toLowerCase();
  const shown = list.filter(p => !q || [p.name, p.company, p.role, p.city, ...(p.sectors || []), ...p.reasons].join(' ').toLowerCase().includes(q));
  $$('#kindSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === S.kind));
  const c = S.config;
  $('#peopleMeta').textContent = `Ranked from ${c.inPool || '…'} startups, ${c.founders || '…'} founders and ${(c.talent || 0).toLocaleString('en-IN')} people on hiring teams, by what you share.`;
  $('#people').innerHTML = shown.map(p => `
    <div class="card person ${S.selected.has(p.id) ? 'sel' : ''}">
      <div class="p-top" data-open="${p.id}">
        <div class="avatar" style="background:${color(p.company)}">${initials(p.name)}</div>
        <div><div class="p-name">${esc(p.name)}</div><div class="p-role">${esc(p.role)} · <b>${esc(p.company)}</b>${p.city ? ' · ' + esc(p.city) : ''}</div></div>
        <div class="ring" style="--p:${p.score}" title="Match score"><span>${p.score}</span></div>
      </div>
      <div class="chips">${p.reasons.slice(0, 5).map((r, i) => reasonTag(r, i, true)).join('')}${p.reasons.length > 5 ? `<span class="tag plain">+${p.reasons.length - 5}</span>` : ''}</div>
      <div class="p-foot"><span class="kind">${p.kind === 'founder' ? '🚀 Founder' : '🔥 Hiring team'}</span>
        <button class="btn small add ${S.selected.has(p.id) ? 'on' : ''}" data-sel="${p.id}">${S.selected.has(p.id) ? '✓ Added' : '+ Add'}</button></div>
    </div>`).join('') || `<div class="empty"><span class="sticker">🔍 Nothing here</span><p>Try another tab, or add interests and skills in your facts.</p></div>`;
  updateDock();
}
function updateDock() {
  const n = S.selected.size;
  $('#selCount').textContent = n;
  $('#dock').classList.toggle('hidden', !n || S.view !== 'people');
  $('#dockText').textContent = `${n} ${n === 1 ? 'person' : 'people'} picked`;
  save();
}
$('#kindSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.kind = b.dataset.k; renderPeople(); };
$('#search').oninput = renderPeople;
$('#people').addEventListener('click', e => {
  const sel = e.target.closest('[data-sel]');
  if (sel) { const id = sel.dataset.sel; S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id); return renderPeople(); }
  const o = e.target.closest('[data-open]'); if (o) openPerson(o.dataset.open);
});
$('#toEmailsBtn').onclick = () => show('emails');

// ---------- profile drawer ----------
async function openPerson(id) {
  const p = byId(id);
  $('#drawer').classList.remove('hidden'); $('#scrim').classList.remove('hidden');
  $('#drawerBody').innerHTML = '<span class="spinner"></span>';
  const { startup: s, person: f, colleagues, talentCount } = await api('/api/person/' + id);
  const talent = f.kind === 'talent';
  $('#drawerBody').innerHTML = `
    <div class="d-who"><div class="avatar" style="background:${color(s.name)}">${initials(f.name)}</div>
      <div><h2 style="font-size:26px">${esc(f.name)}</h2><div class="p-role">${esc(f.role)}, ${esc(s.name)}</div></div></div>
    <div class="chips" style="margin-top:12px"><span class="tag ${talent ? 'rose' : 'lilac'}">${talent ? '🔥 Hiring team' : '🚀 Founder'}</span>
      ${f.linkedin ? `<a class="tag sky" href="${esc(f.linkedin)}" target="_blank" rel="noopener">in LinkedIn ↗</a>` : ''}</div>
    ${p ? `<div class="section"><h3>Why they're on your list · ${p.score}/100</h3><div class="chips">${p.reasons.map((r, i) => reasonTag(r, i)).join('') || '<span class="sub">Weak match</span>'}</div></div>` : ''}
    <div class="section"><h3>Background</h3><div class="kv">
      ${talent ? `<span>Role</span><div>${esc(f.role)}</div>` : `
      <span>Education</span><div>${f.education.map(esc).join(', ') || '<span class="sub">Not in database</span>'}</div>
      <span>Past companies</span><div>${f.pastCompanies.map(esc).join(', ') || '<span class="sub">Not in database</span>'}</div>`}
      <span>Co-founders</span><div>${colleagues.map(esc).join(', ') || '—'}</div>
      <span>Hiring team</span><div>${talentCount ? `${talentCount} recruiters in our database` : '—'}</div></div></div>
    <div class="section"><h3>${esc(s.name)}</h3>
      <p style="margin:0 0 10px">${esc(s.what || s.websiteDescription || '') || '<span class="sub">No description yet. Run <code>npm run enrich</code> to fetch one from the company website.</span>'}</p>
      <div class="kv">
      <span>Sectors</span><div>${s.sectors.map(esc).join(', ')}</div>
      ${s.city ? `<span>City</span><div>${esc(s.city)}</div>` : ''}
      ${s.founded ? `<span>Founded</span><div>${s.founded}</div>` : ''}
      ${s.website ? `<span>Website</span><div><a href="${esc(s.website)}" target="_blank" rel="noopener">${esc(s.domain)}</a></div>` : ''}
      ${s.careersUrl ? `<span>Careers</span><div><a href="${esc(s.careersUrl)}" target="_blank" rel="noopener">Open roles ↗</a></div>` : ''}
      <span>Data</span><div>${s.factsChecked ? '<span class="tag mint">✓ facts checked</span>' : s.origin === 'hand-built' ? '<span class="tag sun">check facts before sending</span>' : '<span class="tag plain">from talent database</span>'}</div></div></div>
    <div class="section"><h3>Email</h3><div id="emailBox"><span class="spinner"></span> Checking ${esc(s.domain)}…</div></div>
    <div class="section"><button class="btn primary" style="width:100%" id="drawerSel">${S.selected.has(id) ? '✓ Added to emails' : '+ Add to emails'}</button></div>`;
  $('#drawerSel').onclick = () => { S.selected.add(id); renderPeople(); $('#drawerSel').textContent = '✓ Added to emails'; };
  try { $('#emailBox').innerHTML = emailHtml(await getEmail(id)); } catch (e) { $('#emailBox').textContent = 'Lookup failed: ' + e.message; }
}
async function getEmail(id) { if (!S.emails[id]) S.emails[id] = await api(`/api/person/${id}/email`); return S.emails[id]; }
const STATUS_TEXT = { 'pattern-guess': ['sun', 'Best guess · domain accepts mail'], verified: ['mint', 'Verified by SMTP'], 'catch-all': ['sun', 'Catch-all domain · unconfirmed'], 'no-mx': ['rose', 'Domain has no mail server'], 'not-found': ['rose', 'No pattern accepted'], 'dns-error': ['plain', 'DNS lookup failed'] };
function emailHtml(r) {
  const [cls, label] = STATUS_TEXT[r.status] || ['plain', r.status];
  return `<div class="chips"><span class="tag ${cls}">${label}</span>${r.provider ? `<span class="tag plain">${esc(r.provider)}</span>` : ''}</div>
    <div class="cands">${(r.candidates || []).slice(0, 5).map(c => `<div class="cand ${r.best && c.email === r.best.email ? 'best' : ''}"><span class="mono">${esc(c.email)}</span><span class="sub" style="margin:0">${c.pattern}${c.smtp ? ' · ' + c.smtp : ''}</span></div>`).join('')}</div>
    <p class="sub" style="font-size:13px">${(r.notes || []).map(esc).join(' ')}</p>`;
}
function closeDrawer() { $('#drawer').classList.add('hidden'); $('#scrim').classList.add('hidden'); }
$('#closeDrawer').onclick = closeDrawer; $('#scrim').onclick = closeDrawer;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

// ---------- emails + Email Coach ----------
const cssId = id => id.replace(/[^a-z0-9]/gi, '_');
async function renderDrafts() {
  const ids = [...S.selected];
  if (!ids.length) { $('#drafts').innerHTML = `<div class="empty"><span class="sticker">✉️ No one picked yet</span><p>Go to People and tap "+ Add" on anyone you'd like to write to.</p></div>`; return; }
  $('#drafts').innerHTML = ids.map(id => `<div class="draft" id="d-${cssId(id)}"><div class="card"><span class="spinner"></span> Writing from your shared facts…</div></div>`).join('');
  let existing = [];
  try { existing = await api('/api/outreach'); } catch { }
  for (const id of ids) {
    const person = byId(id); if (!person) continue;
    if (!S.drafts[id]) {
      const [d, em] = await Promise.all([api('/api/draft', { method: 'POST', body: { profile: S.profile, person } }), getEmail(id).catch(() => ({}))]);
      S.drafts[id] = { ...d, to: em.best?.email || em.candidates?.[0]?.email || '', emailStatus: em.status }; save();
      if (!existing.find(x => x.personId === id)) api('/api/outreach/' + encodeURIComponent(id), { method: 'POST', body: { status: 'Drafted', name: person.name, company: person.company, role: person.role, kind: person.kind } }).catch(() => { });
    }
    drawDraft(id, person, existing.find(x => x.personId === id)?.status);
  }
}
function drawDraft(id, p, status) {
  const d = S.drafts[id];
  $('#d-' + cssId(id)).innerHTML = `
    <div class="card">
      <div class="d-head"><div class="d-who"><div class="avatar" style="background:${color(p.company)};width:40px;height:40px;font-size:13px">${initials(p.name)}</div>
        <div><b>${esc(p.name)}</b><div class="p-role">${esc(p.role)}, ${esc(p.company)}</div></div></div>
        <span class="status ${esc((status || 'Drafted').split(' ')[0])}">${esc(status || 'Drafted')}</span></div>
      <label>To <input data-k="to" value="${esc(d.to)}" placeholder="name@company.com"/></label>
      <label>Subject <input data-k="subject" value="${esc(d.subject)}"/></label>
      <label>Email <textarea data-k="body" rows="13">${esc(d.body)}</textarea></label>
      <div class="d-actions">
        <button class="btn primary" data-send="${id}">${S.config.sendMode === 'live' ? 'Send ✉️' : 'Send test to my inbox ✉️'}</button>
        <button class="btn" data-regen="${id}">↺ Rewrite from facts</button>
        ${S.config.llm ? `<button class="btn" data-polish="${id}">✨ Polish (local AI)</button>` : ''}
      </div>
      ${d.polish && !['ok', 'off'].includes(d.polish) ? `<p class="sub" style="font-size:13px">Local AI polish: ${esc(d.polish)}${d.rejectedWords ? ' (it added ' + esc(d.rejectedWords.join(', ')) + ')' : ''}. Kept the factual draft.</p>` : ''}
    </div>
    <div class="card coach" data-coach="${id}"></div>`;
  renderCoach(id);
}

// The Email Coach: scores the draft live, and its truth check flags names that aren't in your facts.
const SPAM = /\b(free|guarantee[d]?|urgent|act now|limited time|100%|dear sir|dear madam|to whom it may concern|click here)\b|!!/i;
function allowedText(id) {
  const d = S.drafts[id], p = byId(id), pr = S.profile || {};
  return [d.facts.join(' '), p.name, p.company, p.role, p.city, ...(p.sectors || []), pr.name, pr.roleWanted, pr.highlight,
    ...(pr.education || []), ...(pr.companies || []), ...(pr.skills || []), ...(pr.links || []), ...(pr.cities || [])].join(' ');
}
function unverifiedNames(text, allowed) {
  const out = new Set();
  // A capitalised word in the middle of a sentence is usually a name (person, company, school).
  // a dot only counts as part of a word when a letter follows it (Next.js), never at the end (Claws.)
  const re = /([.!?:\n]\s*|^\s*)?\b([A-Z](?:[a-zA-Z0-9&-]|\.(?=[a-zA-Z]))+)/g; let m;
  while ((m = re.exec(text))) {
    const w = m[2];
    if (m[1] !== undefined) continue;                     // start of a sentence or line: not necessarily a name
    if (/^(I|I'm|I've|I'd|CV|AI)$/.test(w)) continue;
    if (!allowed.toLowerCase().includes(w.toLowerCase())) out.add(w);
  }
  return [...out];
}
function coach(id) {
  const d = S.drafts[id], p = byId(id), pr = S.profile || {};
  const body = d.body || '', subject = d.subject || '';
  const paras = body.split(/\n\s*\n/);
  const opener = (paras[1] || '').toLowerCase();
  const words = (body.match(/\S+/g) || []).length;
  const asks = (body.match(/\?/g) || []).length;
  const names = unverifiedNames(subject + '\n' + body, allowedText(id));
  const commonVals = p.common.map(c => String(Array.isArray(c.value) ? c.value[0] : c.value).toLowerCase());
  const checks = [
    [20, commonVals.some(v => v && opener.includes(v)) || opener.includes('hiring at') || opener.includes(p.company.toLowerCase()), 'Opens with something you share', 'Open with something you share (school, company, sector)'],
    [15, words >= 50 && words <= 140, `Short and readable (${words} words)`, `${words} words: aim for 50 to 140`],
    [15, asks >= 1 && asks <= 2, 'One clear ask', asks ? 'Too many questions: keep one clear ask' : 'Add one clear ask (a question)'],
    [10, subject.length >= 15 && subject.length <= 70 && subject !== subject.toUpperCase(), 'Subject line is a good length', 'Subject: 15 to 70 characters, no ALL CAPS'],
    [25, !names.length, 'Truth check: every name is one of your facts', `Truth check: not in your facts: ${names.slice(0, 4).join(', ')}`],
    [10, !!pr.highlight && body.toLowerCase().includes(pr.highlight.toLowerCase().slice(0, 18)), 'Has a line in your own words', 'Add your "proud of" line in your own words'],
    [5, !SPAM.test(subject + ' ' + body), 'No spammy phrases', 'Remove spammy phrases (free, urgent, dear sir…)']
  ];
  const score = checks.reduce((s, [pts, ok]) => s + (ok ? pts : 0), 0);
  return { score, checks, names };
}
function renderCoach(id) {
  const box = document.querySelector(`[data-coach="${id}"]`); if (!box) return;
  const { score, checks } = coach(id), d = S.drafts[id];
  const label = score >= 85 ? 'Ready to send 🚀' : score >= 65 ? 'Almost there ✍️' : 'Needs a little work 🛠️';
  box.innerHTML = `
    <div class="coach-top"><div class="ring" style="--p:${score}"><span>${score}</span></div><div><div class="mini" style="margin:0">Email Coach</div><div class="coach-label">${label}</div></div></div>
    <ul class="checks">${checks.map(([, ok, good, bad]) => `<li class="${ok ? 'ok' : 'warn'}">${esc(ok ? good : bad)}</li>`).join('')}</ul>
    <div class="mini">Facts this email uses</div>
    <ul class="facts-used">${d.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="mini">Email address</div>
    <p class="sub" style="font-size:13px;margin:0">${esc((STATUS_TEXT[d.emailStatus] || ['', d.emailStatus || 'unknown'])[1])}. ${S.config.sendMode === 'live' ? '' : 'Test mode: it is never sent to this address.'}</p>`;
}
$('#drafts').addEventListener('input', e => {
  const k = e.target.dataset.k; if (!k) return;
  const id = [...S.selected].find(i => e.target.closest('.draft').id === 'd-' + cssId(i));
  S.drafts[id][k] = e.target.value; save(); renderCoach(id);
});
$('#drafts').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.send || b.dataset.regen || b.dataset.polish; if (!id) return;
  const p = byId(id);
  if (b.dataset.regen || b.dataset.polish) {
    b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
    const d = await api('/api/draft', { method: 'POST', body: { profile: S.profile, person: p, polish: !!b.dataset.polish } });
    S.drafts[id] = { ...S.drafts[id], ...d }; save(); return drawDraft(id, p);
  }
  const d = S.drafts[id];
  if (coach(id).names.length && !confirm('The truth check found names that are not in your facts. Send anyway?')) return;
  b.disabled = true; b.innerHTML = '<span class="spinner"></span> Sending…';
  try {
    const r = await api('/api/send', { method: 'POST', body: { personId: id, founderName: p.name, founderEmail: d.to, company: p.company, role: p.role, kind: p.kind, subject: d.subject, body: d.body, fromName: S.profile.name } });
    drawDraft(id, p, 'Sent');
    toast(`✓ Sent to <b>${esc(r.deliveredTo)}</b> (${r.mode} mode)` + (r.previewUrl ? ` · <a href="${esc(r.previewUrl)}" target="_blank" rel="noopener">open preview</a>` : ''), 9000);
  } catch (err) { b.disabled = false; b.textContent = 'Retry send'; toast('Send failed: ' + esc(err.message), 7000); }
});

// ---------- tracker (kanban) ----------
const COLS = [['Drafted', '📝'], ['Sent', '✉️'], ['Replied', '💬'], ['Call booked', '☕'], ['Closed', '📦']];
async function loadTracker() {
  const rows = await api('/api/outreach');
  rows.forEach(r => { if (['Not interested', 'No reply'].includes(r.status)) r.status = 'Closed'; });
  const today = new Date().toISOString().slice(0, 10);
  const n = s => rows.filter(r => r.status === s).length;
  const sent = rows.filter(r => r.status !== 'Drafted').length, replied = n('Replied') + n('Call booked');
  const due = rows.filter(r => r.status === 'Sent' && r.followUpOn && r.followUpOn <= today).length;
  $('#stats').innerHTML = [['Contacted', sent], ['Replies', replied], ['Reply rate', sent ? Math.round(replied / sent * 100) + '%' : '—'], ['Follow-ups due', due]]
    .map(([k, v]) => `<div class="card"><span class="sub" style="margin:0">${k}</span><b>${v}</b></div>`).join('');
  $('#board').innerHTML = COLS.map(([c, emo]) => `
    <div class="col" data-col="${c}"><h4><span>${emo} ${c}</span><span class="sub" style="margin:0">${n(c)}</span></h4>
      ${rows.filter(r => r.status === c).map(r => `
        <div class="tcard" draggable="true" data-id="${esc(r.personId)}">
          <b>${esc(r.name || r.personId)}</b><span class="muted">${esc(r.company || '')}</span>
          ${r.sentAt ? `<div class="muted">Sent ${new Date(r.sentAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>` : ''}
          ${r.status === 'Sent' && r.followUpOn && r.followUpOn <= today ? '<span class="due">⏰ Follow up today</span>' : ''}
          ${r.status === 'Sent' ? `<input type="date" data-t="followUpOn" value="${esc(r.followUpOn || '')}" title="Follow-up date"/>` : ''}
          <input data-t="notes" value="${esc(r.notes || '')}" placeholder="Add a note"/>
        </div>`).join('') || '<p class="sub" style="font-size:13px;text-align:center">Drop here</p>'}
    </div>`).join('');
}
let dragId = null;
$('#board').addEventListener('dragstart', e => { dragId = e.target.closest('.tcard')?.dataset.id; });
$('#board').addEventListener('dragover', e => { const c = e.target.closest('.col'); if (c) { e.preventDefault(); c.classList.add('over'); } });
$('#board').addEventListener('dragleave', e => e.target.closest('.col')?.classList.remove('over'));
$('#board').addEventListener('drop', async e => {
  const c = e.target.closest('.col'); if (!c || !dragId) return;
  e.preventDefault();
  await api('/api/outreach/' + encodeURIComponent(dragId), { method: 'POST', body: { status: c.dataset.col } });
  dragId = null; loadTracker();
});
$('#board').addEventListener('change', async e => {
  const k = e.target.dataset.t; if (!k) return;
  await api('/api/outreach/' + encodeURIComponent(e.target.closest('.tcard').dataset.id), { method: 'POST', body: { [k]: e.target.value } });
  if (k === 'followUpOn') loadTracker();
});

// ---------- boot ----------
(async () => {
  S.config = await api('/api/config');
  const m = $('#modeBanner');
  if (S.config.sendMode === 'live') { m.classList.add('live'); m.textContent = '● LIVE: emails go to real people'; }
  else m.textContent = `● Test mode: emails go to ${S.config.testRecipient || 'a test inbox'}, never to the person`;
  $('#heroStats').innerHTML = `📬 <b>${S.config.inPool}</b> startups · <b>${S.config.founders}</b> founders · <b>${S.config.talent.toLocaleString('en-IN')}</b> people on hiring teams`;
  const ok = { landing: true, profile: !!S.profile, people: S.lists.all.length > 0, emails: S.selected.size > 0 && S.lists.all.length > 0, tracker: true };
  show(ok[S.view] ? S.view : 'landing');
})().catch(e => toast('Could not reach the server: ' + esc(e.message) + '. Is it running?', 10000));
