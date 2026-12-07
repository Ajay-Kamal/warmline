// Writes a short email using ONLY facts from (a) the user's reviewed profile and (b) the database.
// Two templates: one for founders, one for talent-team members. Both are fact-only.
// Optional local LLM polish (Ollama) is guarded so it cannot add names or claims.

function first(name) { return (name || '').split(/\s+/)[0]; }
function list(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
// lowercase the first letter, except for 'I', acronyms (API) and brand-style words (GoKwik)
function lc(s) { return !s || /^I\b/.test(s) || /^[A-Z]{2}/.test(s) || /^[A-Z][a-z]*[A-Z]/.test(s) ? s : s[0].toLowerCase() + s.slice(1); }
const VERB_START = /^(Builds|Helps|Makes|Provides|Offers|Lets|Enables|Connects|Powers|Gives|Simplifies|Automates|Delivers|Creates|Turns|Brings|Runs|Operates)\b/;
function aOrAn(w) { return /^[aeiou]/i.test(w) ? 'an' : 'a'; }

// Sector ids are lowercase in the data; this is how they read in a sentence
const SECTOR_LABEL = { ai: 'AI', 'b2b saas': 'B2B SaaS', 'hr tech': 'HR tech', 'd2c': 'D2C', 'developer tools': 'developer tools', 'food delivery': 'food', 'e-commerce': 'e-commerce' };
const sectorName = s => SECTOR_LABEL[s] || s;
const ROLE_LABEL = { software: 'software engineer', product: 'product builder', design: 'product designer', data: 'data analyst', growth: 'growth marketer' };

function describeUser(p) {
  const skills = (p.skills || []).slice(0, 3);
  if (ROLE_LABEL[p.role]) return { label: ROLE_LABEL[p.role], skills };
  const design = (p.skills || []).some(s => /figma|ui design|ux|prototyp|wirefram|adobe/i.test(s));
  const build = (p.skills || []).some(s => /flutter|react|node|kotlin|swift|python|java/i.test(s));
  return { label: design && build ? 'designer-developer' : design ? 'product designer' : 'software engineer', skills };
}

function compose(profile, person, startup) {
  const facts = []; // shown in the UI so the user can see exactly what the email claims
  const me = describeUser(profile);
  const talent = person.kind === 'talent';
  const find = t => person.common.find(c => c.type === t);
  let hook = find('school') || find('company') || find('schoolFamily') || find('sector');
  if (hook?.type === 'sector') hook = { ...hook, value: sectorName(hook.value) };

  // ----- subject -----
  let subject;
  if (hook?.type === 'school') subject = `Fellow ${hook.value} grad, keen to build at ${startup.name}`;
  else if (hook?.type === 'company') subject = `Ex-${hook.value}, keen to build at ${startup.name}`;
  else if (talent) subject = `${cap(me.label)} interested in roles at ${startup.name}`;
  else if (me.skills[0]) subject = `${cap(me.label)} who'd love to build at ${startup.name}`;
  else subject = `Early-career ${me.label} interested in ${startup.name}`;

  // ----- opening line -----
  let opener;
  if (hook?.type === 'school') { opener = `We share ${hook.value}. I studied there too, so I wanted to reach out directly.`; facts.push(`You and ${first(person.name)} both studied at ${hook.value}`); }
  else if (hook?.type === 'company') { opener = `We both have ${hook.value} on our CVs, which is part of why I'm writing.`; facts.push(`You and ${first(person.name)} both worked at ${hook.value}`); }
  else if (talent) { opener = `I'm writing because you work on hiring at ${startup.name} (${person.role}), so I hoped you'd be the right person to ask.`; facts.push(`${first(person.name)}'s title: ${person.role}`); }
  else if (hook?.type === 'schoolFamily') { opener = `As a fellow ${hook.value} student, I've followed what you've built at ${startup.name}.`; facts.push(`You both come from the ${hook.value} system`); }
  else if (hook?.type === 'sector') { opener = `I care a lot about ${hook.value}, and ${startup.name} is one of the teams I'd most like to learn from.`; facts.push(`You listed ${hook.value} as an interest`); }
  else opener = `I've been following ${startup.name} and wanted to reach out directly.`;

  // ----- why them (database fact; never invented) -----
  let why;
  if (startup.what) {
    const w = startup.what.replace(/[.…]$/, '');
    // descriptions come in three shapes; each needs a different sentence to read naturally
    if (w.toLowerCase().startsWith(startup.name.toLowerCase())) why = `${w}, and that's the kind of product I want to work on.`; // "GoKwik helps D2C brands…"
    else if (VERB_START.test(w)) why = `${startup.name} ${lc(w)}, and that's the kind of product I want to work on.`;          // "Builds AI models…"
    else why = `I like what ${startup.name} is building: ${lc(w)}.`;                                                           // "Payments infrastructure for…"
    facts.push(`${startup.name}: ${startup.what}`);
  }
  else if (talent && hook?.type === 'sector') { why = `I care a lot about ${hook.value}, which is a big part of why ${startup.name} stands out to me.`; facts.push(`You listed ${hook.value} as an interest; ${startup.name} is in ${hook.value}`); }
  else { why = `${startup.name} is a team I'd genuinely like to learn from.`; }

  // ----- what I bring (profile facts only) -----
  let bring = me.skills.length ? `I'm ${aOrAn(me.label)} ${me.label} working with ${list(me.skills)}.` : `I'm an early-career ${me.label}.`;
  if (me.skills.length) facts.push(`Your skills: ${me.skills.join(', ')}`);
  const edu = hook?.type !== 'school' && profile.education?.[0], co = hook?.type !== 'company' && profile.companies?.[0];
  if (edu) facts.push(`Your education: ${edu}`);
  if (co) facts.push(`Your experience: ${co}`);
  if (edu && co) bring += ` I studied at ${edu} and have worked at ${co}.`;
  else if (edu) bring += ` I studied at ${edu}.`;
  else if (co) bring += ` I've worked at ${co}.`;
  if (profile.highlight) { bring += ` Recently, ${lc(profile.highlight.replace(/\.$/, ''))}.`; facts.push(`Your highlight: ${profile.highlight}`); }

  const skillFit = find('skills');
  const fitLine = skillFit ? ` I think I could be useful on your ${list(skillFit.value.map(sectorName))} work.` : '';

  const roleAsk = profile.roleWanted ? `${profile.roleWanted} roles` : `early-career ${me.label} roles`;
  const ask = talent
    ? `Are you hiring for ${roleAsk}? If so, could I send you my CV?`
    : `Would you be open to a 15-minute call, or could you point me to the right person for ${roleAsk}?`;

  const sign = [profile.name || '', (profile.links || [])[0] || ''].filter(Boolean).join('\n');
  const body = `Hi ${first(person.name)},\n\n${opener}\n\n${why} ${bring}${fitLine}\n\n${ask}\n\nThanks,\n${sign}`;
  return { subject, body, facts, method: 'template' };
}
function cap(s) { return s[0].toUpperCase() + s.slice(1); }

// ---------- optional: local open-source LLM polish (Ollama), never required ----------
function capitalisedWords(t) { return new Set((t.match(/\b[A-Z][a-zA-Z0-9.&-]{2,}\b/g) || [])); }
function passesGuard(draft, polished) {
  const allowed = capitalisedWords(draft.subject + ' ' + draft.body);
  const common = new Set(['Hi', 'Hello', 'Thanks', 'Thank', 'Best', 'Regards', 'Would', 'Could', 'Recently', 'Happy', 'Also', 'Since', 'The', 'And', 'But', 'This', 'That', 'Your', 'You', 'Our', 'Looking', 'Cheers', 'Warm', 'Dear', 'Are', 'If']);
  const bad = [...capitalisedWords(polished)].filter(w => !allowed.has(w) && !common.has(w));
  return { ok: bad.length === 0 && polished.length < draft.body.length * 1.4, bad };
}
async function polishWithOllama(draft) {
  const url = process.env.OLLAMA_URL;
  if (!url) return { ...draft, polish: 'off' };
  try {
    const prompt = `Rewrite this cold email to sound warm and natural. Keep it under 130 words. Do NOT add any new facts, names, companies, numbers or claims. Keep the greeting and sign-off. Return only the email body.\n\n${draft.body}`;
    const r = await fetch(url.replace(/\/$/, '') + '/api/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.OLLAMA_MODEL || 'llama3.2:3b', prompt, stream: false, options: { temperature: 0.4 } }),
      signal: AbortSignal.timeout(60000)
    });
    const out = (await r.json()).response?.trim();
    if (!out) return { ...draft, polish: 'empty' };
    const g = passesGuard(draft, out);
    if (!g.ok) return { ...draft, polish: 'rejected', rejectedWords: g.bad };
    return { ...draft, body: out, method: 'template+llm', polish: 'ok' };
  } catch (e) { return { ...draft, polish: 'unavailable' }; }
}

module.exports = { compose, polishWithOllama, passesGuard };
