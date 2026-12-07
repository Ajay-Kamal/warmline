// Runs the email-finding pipeline over every founder in data/startups.json.
//   npm run verify            -> pattern + MX check (free, works on any network)
//   npm run verify -- --probe -> also SMTP RCPT probe + catch-all test (needs outbound port 25)
// Writes data/email-verification.csv and prints a summary you can paste into the methodology doc.
const fs = require('fs');
const path = require('path');
const startups = require('../data/startups.json');
const { findEmail } = require('../lib/emailfinder');

const probe = process.argv.includes('--probe');

(async () => {
  const rows = [];
  const t0 = Date.now();
  const limit = process.argv.includes('--limit') ? +process.argv[process.argv.indexOf('--limit') + 1] : Infinity;
  const pool = startups.filter(s => s.inPool && s.domain);
  outer: for (const s of pool) {
    for (const f of s.people) {
      if (rows.length >= limit) break outer;
      const r = await findEmail(f.name, s.domain, { probe });
      rows.push({ company: s.name, person: f.name, kind: f.kind, domain: s.domain, provider: r.provider || '', status: r.status, best: r.best?.email || '', mx: r.mx[0] || '' });
      process.stdout.write(`${r.status.padEnd(14)} ${s.domain.padEnd(20)} ${f.name.padEnd(22)} ${r.best?.email || ''}\n`);
    }
  }
  const csv = ['company,person,kind,domain,mail_provider,status,best_guess,mx_host', ...rows.map(r => Object.values(r).map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'email-verification.csv'), csv);

  const by = k => rows.reduce((m, r) => (m[r[k]] = (m[r[k]] || 0) + 1, m), {});
  const domains = new Set(rows.map(r => r.domain)).size;
  console.log('\n===== SUMMARY =====');
  console.log(`People: ${rows.length} across ${domains} domains, in ${((Date.now() - t0) / 1000).toFixed(1)}s, mode: ${probe ? 'pattern + MX + SMTP probe' : 'pattern + MX'}`);
  console.log('Status:', by('status'));
  console.log('Mail providers:', by('provider'));
  console.log('Saved data/email-verification.csv');
})();
