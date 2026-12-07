// Founder email finding + verification, all with free building blocks.
// 1) Guess candidates from common patterns   2) Check the domain can receive mail (MX via DNS)
// 3) Optional SMTP "RCPT TO" probe (needs outbound port 25; run from a VPS or locally)
// 4) Catch-all detection: if a random address is also accepted, the server can't confirm anyone.
const dns = require('dns').promises;
const net = require('net');

// Ordered by how often each shape is used by founders of small/medium startups.
const PATTERNS = [
  ['{first}', 'first'], ['{first}.{last}', 'first.last'], ['{first}{last}', 'firstlast'],
  ['{f}{last}', 'flast'], ['{f}.{last}', 'f.last'], ['{first}{l}', 'firstl'], ['{last}', 'last'], ['{first}_{last}', 'first_last']
];

function clean(s) { return (s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').toLowerCase().trim(); }

function candidates(fullName, domain) {
  const parts = clean(fullName).split(/\s+/).filter(Boolean);
  const firstN = parts[0] || '', last = parts.length > 1 ? parts[parts.length - 1] : '';
  const v = { first: firstN, last, f: firstN[0] || '', l: last[0] || '' };
  const out = [];
  for (const [tpl, name] of PATTERNS) {
    if (!last && /last|\{l\}/.test(tpl)) continue;
    const local = tpl.replace(/\{(\w+)\}/g, (_, k) => v[k]);
    if (local) out.push({ email: `${local}@${domain}`, pattern: name });
  }
  return out.filter((c, i, a) => a.findIndex(x => x.email === c.email) === i);
}

function providerFromMx(host = '') {
  const h = host.toLowerCase();
  if (h.includes('google') || h.includes('googlemail')) return 'Google Workspace';
  if (h.includes('outlook') || h.includes('protection.outlook')) return 'Microsoft 365';
  if (h.includes('zoho')) return 'Zoho Mail';
  if (h.includes('pphosted') || h.includes('proofpoint')) return 'Proofpoint (security gateway)';
  if (h.includes('mimecast')) return 'Mimecast (security gateway)';
  return 'Other';
}

// MX lookup: system DNS first, DNS-over-HTTPS fallback (works on hosts where UDP DNS is restricted)
async function mx(domain) {
  try {
    const r = await dns.resolveMx(domain);
    if (r.length) return r.sort((a, b) => a.priority - b.priority).map(x => x.exchange);
  } catch (_) { /* fall through */ }
  for (const url of [
    `https://cloudflare-dns.com/dns-query?name=${domain}&type=MX`,
    `https://dns.google/resolve?name=${domain}&type=MX`
  ]) {
    try {
      const j = await (await fetch(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) })).json();
      const ans = (j.Answer || []).filter(a => a.type === 15).map(a => a.data.split(' '))
        .sort((a, b) => +a[0] - +b[0]).map(a => a[1].replace(/\.$/, ''));
      return ans;
    } catch (_) { /* try next */ }
  }
  throw new Error('DNS lookup failed');
}

// Talks SMTP just far enough to ask "would you accept mail for this address?" then quits.
// Sends no email. Many networks block port 25, which is why this is optional.
function rcptProbe(mxHost, addresses, { port = 25, from = process.env.PROBE_FROM || 'probe@example.com', helo = process.env.PROBE_HELO || 'example.com', timeout = 10000 } = {}) {
  return new Promise(resolve => {
    const results = {};
    const sock = net.createConnection(port, mxHost);
    const steps = [`EHLO ${helo}`, `MAIL FROM:<${from}>`, ...addresses.map(a => `RCPT TO:<${a}>`), 'QUIT'];
    let i = -1, buf = '';
    const done = err => { sock.destroy(); resolve({ results, error: err || null }); };
    sock.setTimeout(timeout, () => done('timeout (port 25 probably blocked)'));
    sock.on('error', e => done(e.code || e.message));
    sock.on('data', d => {
      buf += d.toString();
      if (!buf.endsWith('\n')) return;                       // wait for a complete line
      const last = buf.trim().split(/\r?\n/).pop();
      if (!/^\d{3} /.test(last)) return;                     // "250-..." = more lines coming
      const code = +last.slice(0, 3);
      buf = '';
      // i = -1 greeting, 0 EHLO reply, 1 MAIL FROM reply, 2.. RCPT replies
      if (i >= 2 && i - 2 < addresses.length) results[addresses[i - 2]] = code;
      if ((i === -1 || i === 0 || i === 1) && code >= 400) return done(`server refused at step ${i + 1} (${code})`);
      i++;
      if (i < steps.length) sock.write(steps[i] + '\r\n'); else done();
    });
  });
}

// Full check for one founder. probe=false gives the free, safe-anywhere version (pattern + MX).
async function findEmail(fullName, domain, { probe = false } = {}) {
  const cands = candidates(fullName, domain);
  const out = { domain, candidates: cands, mx: [], provider: null, status: 'unknown', best: null, notes: [] };
  try { out.mx = await mx(domain); } catch (e) { out.status = 'dns-error'; out.notes.push(e.message); return out; }
  if (!out.mx.length) { out.status = 'no-mx'; out.notes.push('Domain has no mail server; do not send.'); return out; }
  out.provider = providerFromMx(out.mx[0]);
  out.best = cands[0];
  out.status = 'pattern-guess';
  out.notes.push(`Mail handled by ${out.provider}. Best guess uses the most common founder pattern (${cands[0].pattern}).`);
  if (!probe) return out;

  const random = `zz-${Math.random().toString(36).slice(2, 10)}@${domain}`;
  const r = await rcptProbe(out.mx[0], [random, ...cands.map(c => c.email)]);
  if (r.error) { out.notes.push('SMTP probe failed: ' + r.error); return out; }
  if (r.results[random] === 250) { out.status = 'catch-all'; out.notes.push('Server accepts any address (catch-all): cannot confirm. Use a paid verifier or a public source.'); return out; }
  cands.forEach(c => { c.smtp = r.results[c.email]; });
  const hit = cands.find(c => c.smtp === 250);
  if (hit) { out.status = 'verified'; out.best = hit; } else { out.status = 'not-found'; out.best = null; }
  return out;
}

module.exports = { candidates, mx, rcptProbe, findEmail, providerFromMx };
