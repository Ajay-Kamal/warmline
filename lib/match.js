// Ranks people (founders AND talent-team members) for one user profile.
// Every point of score comes with a human-readable reason, and the email may only use facts that produced a reason.
const startups = require('../data/startups.json');
const { SKILL_TO_TAGS } = require('./extract');

const W = {
  school: 40, schoolFamily: 12, company: 35,
  sector: 12, sectorMax: 30, skill: 6, skillMax: 24, city: 10,
  roleFit: 5, hiringTeam: 6, talentBase: 8, levelFit: 10, approachable: 4
};
const MAX_PER_COMPANY = 2; // so one company with 23 recruiters can't flood the list

// Onboarding answer "what role" -> kinds of work, matched against company tags
const ROLE_TO_TAGS = {
  software: ['backend', 'web', 'mobile', 'ai', 'devops'], product: ['design', 'web', 'mobile'],
  design: ['design', 'design system', 'motion design'], data: ['data', 'ai', 'ml'],
  growth: ['marketing', 'content', 'data'], other: []
};

const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
const family = s => (norm(s).match(/^(iit|nit|iiit|iim|bits)\b/) || [])[1];

function userTags(profile) {
  const tags = new Set(ROLE_TO_TAGS[profile.role] || []);
  for (const s of profile.skills || []) (SKILL_TO_TAGS[s.toLowerCase()] || []).forEach(t => tags.add(t));
  return tags;
}

function scorePerson(profile, startup, person, tags) {
  let score = 0;
  const reasons = [], common = [];
  const add = (pts, reason, c) => { score += pts; if (reason) reasons.push(reason); if (c) common.push(c); };

  // 1. Same school / school family (founders only have education data)
  const mySchools = (profile.education || []).map(norm);
  const sameSchool = person.education.find(e => mySchools.includes(norm(e)));
  if (sameSchool) add(W.school, `You both studied at ${sameSchool}`, { type: 'school', value: sameSchool });
  else {
    const myFam = new Set((profile.education || []).map(family).filter(Boolean));
    const fam = person.education.map(family).find(f => f && myFam.has(f));
    if (fam) add(W.schoolFamily, `Both from the ${fam.toUpperCase()} system`, { type: 'schoolFamily', value: fam.toUpperCase() });
  }

  // 2. Same past company (or the user already worked at this company)
  const myCos = (profile.companies || []).map(norm);
  const sameCo = person.pastCompanies.find(c => myCos.includes(norm(c)));
  if (sameCo) add(W.company, `You both worked at ${sameCo}`, { type: 'company', value: sameCo });

  // 3. Sector the user cares about
  const sectors = startup.sectors.filter(s => (profile.interests || []).includes(s));
  if (sectors.length) add(Math.min(W.sectorMax, sectors.length * W.sector), `Builds in ${sectors.join(', ')}, which you care about`, { type: 'sector', value: sectors[0] });

  // 4. Skills / chosen role fit the kind of work they do
  const fit = startup.tags.filter(t => tags.has(t));
  if (fit.length) add(Math.min(W.skillMax, fit.length * W.skill), `Your skills fit their ${fit.slice(0, 3).join(', ')} work`, { type: 'skills', value: fit.slice(0, 3) });

  // 5. Location
  if ((profile.cities || []).includes(startup.city) || ((profile.cities || []).includes('Remote') && !startup.city))
    add(W.city, `Based in ${startup.city}, a city you'd work in`, { type: 'city', value: startup.city });

  // 6. Hiring signal: a company with several recruiters in the database is very likely hiring
  const talentCount = startup.people.filter(p => p.kind === 'talent').length;
  if (talentCount >= 3) add(W.hiringTeam, `Active hiring team (${talentCount} recruiters listed)`, { type: 'hiring', value: talentCount });

  // 7. Is this the right PERSON to ask?
  if (person.kind === 'talent') {
    const t = person.role.toLowerCase();
    const early = ['student', 'early'].includes(profile.level);
    const leadershipHiring = /leadership|executive search|cxo|senior hiring/.test(t);
    // Interns and trainees on a hiring team can't decide on candidates: rank them low
    if (/\b(intern|trainee)\b/.test(t)) add(-6);
    else add(W.talentBase, 'Works in hiring, so your email reaches someone who screens candidates');
    if (early && /campus|university|graduate|early career|fresher|internship hiring/.test(t)) add(W.levelFit, 'Handles campus and early-career hiring');
    else if (profile.level === 'senior' && leadershipHiring) add(W.levelFit, 'Handles leadership hiring');
    else if (early && leadershipHiring) add(-4); // hires executives, not early-career people
    else if (early && /recruiter|specialist|partner|associate|manager/.test(t) && !/chief|head|director|vp|vice president|\bintern\b/.test(t)) add(W.approachable, 'Hands-on recruiter, more likely to reply than a department head');
    if (/tech|engineering|product|software/.test(t) && tags.size) add(W.roleFit, 'Recruits for tech and product roles');
  } else {
    if (/cto/i.test(person.role) && (tags.has('mobile') || tags.has('backend') || tags.has('web'))) add(W.roleFit, 'CTO: closest to the engineering team');
    else if (/ceo|founder$/i.test(person.role)) add(2);
  }

  return { score: Math.min(100, score), reasons, common };
}

function rankPeople(profile, { limit = 80, kind = 'all' } = {}) {
  const tags = userTags(profile);
  const all = [];
  for (const s of startups) {
    if (!s.inPool) continue;
    s.people.forEach((p, i) => {
      if (kind !== 'all' && p.kind !== kind) return;
      const r = scorePerson(profile, s, p, tags);
      if (r.score > 0) all.push({
        id: `${s.id}:${i}`, name: p.name, role: p.role, kind: p.kind, linkedin: p.linkedin || '',
        company: s.name, companyId: s.id, city: s.city, domain: s.domain, sectors: s.sectors,
        score: r.score, reasons: r.reasons, common: r.common
      });
    });
  }
  all.sort((a, b) => b.score - a.score || (a.kind === 'founder' ? -1 : 1) || a.company.localeCompare(b.company));
  const perCo = {}, out = [];
  for (const p of all) {
    if ((perCo[p.companyId] = (perCo[p.companyId] || 0) + 1) > MAX_PER_COMPANY) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

function getPerson(id) {
  const [sid, idx] = id.split(':');
  const s = startups.find(x => x.id === sid);
  if (!s || !s.people[idx]) return null;
  const p = s.people[idx];
  return {
    startup: s, founder: p, person: p,
    colleagues: s.people.filter((x, i) => i !== +idx && x.kind === 'founder').map(x => x.name),
    talentCount: s.people.filter(x => x.kind === 'talent').length
  };
}

function stats() {
  const pool = startups.filter(s => s.inPool);
  const people = pool.flatMap(s => s.people);
  return {
    companies: startups.length, inPool: pool.length,
    founders: people.filter(p => p.kind === 'founder').length,
    talent: people.filter(p => p.kind === 'talent').length,
    excluded: startups.length - pool.length,
    withDescription: pool.filter(s => s.what).length
  };
}

module.exports = { rankPeople, getPerson, scorePerson, userTags, stats };
