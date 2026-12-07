// Fills missing company details from each company's OWN public homepage. Free, no API keys.
//   npm run enrich                 -> enrich every company that has no description yet
//   npm run enrich -- --limit 50   -> only the first 50 (quick try)
//   npm run enrich -- --all        -> re-check every company
//
// For each company it makes ONE ordinary GET request to the homepage (like a browser visit) and reads:
//   - <meta name="description"> / og:description / <title>  -> "what" (what the company does)
//   - words on the page (payments, students, AI...)          -> extra sectors for matching
//   - a link containing careers / jobs / join-us              -> careersUrl (a hiring signal)
// It never logs in, never follows more than the homepage, and waits politely between requests.
const fs = require('fs');
const path = require('path');
const { SECTOR_KEYWORDS } = require('../lib/extract');

const FILE = path.join(__dirname, '..', 'data', 'startups.json');
const args = process.argv.slice(2);
const LIMIT = args.includes('--limit') ? +args[args.indexOf('--limit') + 1] : Infinity;
const ALL = args.includes('--all');
const CONCURRENCY = 6;

const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function meta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || '') : '';
}
function textOf(html) {
  return decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).toLowerCase().slice(0, 20000);
}

async function enrichOne(s) {
  const url = s.website || `https://${s.domain}`;
  const res = await fetch(url, {
    redirect: 'follow', signal: AbortSignal.timeout(10000),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; WarmlineEnricher/1.0; one homepage visit per company)', accept: 'text/html' }
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = (await res.text()).slice(0, 500000);
  const desc = meta(html, 'description') || meta(html, 'og:description') || decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '');
  const body = ' ' + textOf(html) + ' ' + desc.toLowerCase() + ' ';
  const found = Object.entries(SECTOR_KEYWORDS)
    .filter(([, kws]) => kws.filter(k => new RegExp('(^|[^a-z])' + k.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(body)).length >= 2)
    .map(([sec]) => sec);
  const careers = html.match(/href=["']([^"']*(?:careers?|jobs|join-us|work-with-us|hiring)[^"']*)["']/i)?.[1];
  const out = { websiteDescription: desc.slice(0, 220) };
  if (!s.what && desc) out.what = desc.slice(0, 160).replace(/\s+\S*$/, '') + (desc.length > 160 ? '…' : '');
  if (found.length) out.sectors = [...new Set([...s.sectors, ...found])].slice(0, 5);
  if (careers) out.careersUrl = careers.startsWith('http') ? careers : new URL(careers, res.url).href;
  return out;
}

(async () => {
  const db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const todo = db.filter(s => s.inPool && s.domain && (ALL || !s.enrichedAt)).slice(0, LIMIT);
  console.log(`Enriching ${todo.length} companies from their homepages (${CONCURRENCY} at a time)…`);
  let ok = 0, fail = 0, i = 0;
  async function worker() {
    while (i < todo.length) {
      const s = todo[i++];
      try {
        Object.assign(s, await enrichOne(s), { enrichedAt: new Date().toISOString().slice(0, 10), source: s.source || s.website });
        ok++; console.log(`  ✓ ${s.name.padEnd(32)} ${(s.what || '').slice(0, 70)}`);
      } catch (e) { fail++; s.enrichError = e.message; console.log(`  ✗ ${s.name.padEnd(32)} ${e.message}`); }
      await new Promise(r => setTimeout(r, 300)); // be polite
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  fs.writeFileSync(FILE, JSON.stringify(db, null, 1));
  console.log(`\nDone: ${ok} enriched, ${fail} failed. Saved data/startups.json`);
})();
