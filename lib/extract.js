// Turns raw CV text (+ a few form answers) into structured facts.
// Rule-based on purpose: free, fast, explainable, and the user reviews every fact before use.

// ---------- dictionaries ----------
const SKILLS = [
  'Flutter', 'Dart', 'Firebase', 'React', 'React Native', 'Next.js', 'Node.js', 'Express', 'JavaScript',
  'TypeScript', 'Python', 'Java', 'Kotlin', 'Swift', 'Go', 'C++', 'SQL', 'MongoDB', 'PostgreSQL', 'MySQL',
  'GraphQL', 'REST APIs', 'Docker', 'AWS', 'GCP', 'Git', 'Figma', 'Adobe XD', 'UI Design', 'UX Research',
  'Prototyping', 'Wireframing', 'Design Systems', 'HTML', 'CSS', 'Tailwind', 'Machine Learning', 'Android', 'iOS',
  'Redux', 'Provider', 'Riverpod', 'Bloc', 'Socket.io', 'Razorpay', 'Data Analysis', 'Excel'
];
// skill -> what kind of work it signals (matched against startup.tags)
const SKILL_TO_TAGS = {
  flutter: ['mobile', 'android', 'ios'], dart: ['mobile'], 'react native': ['mobile'], kotlin: ['mobile', 'android'],
  swift: ['mobile', 'ios'], android: ['mobile', 'android'], ios: ['mobile', 'ios'], firebase: ['mobile', 'backend'],
  react: ['web'], 'next.js': ['web'], html: ['web'], css: ['web'], javascript: ['web'], typescript: ['web'],
  'node.js': ['backend'], express: ['backend'], python: ['backend', 'data', 'ai'], java: ['backend'], go: ['backend'],
  sql: ['backend', 'data'], mongodb: ['backend'], postgresql: ['backend'], mysql: ['backend'], graphql: ['graphql', 'backend'],
  'rest apis': ['backend'], docker: ['devops'], aws: ['devops'], figma: ['design'], 'adobe xd': ['design'],
  'ui design': ['design'], 'ux research': ['design'], prototyping: ['design'], wireframing: ['design'],
  'design systems': ['design', 'design system'], 'machine learning': ['ai', 'ml'], 'data analysis': ['data']
};
// interest keywords -> sector names used in the startup database
const SECTOR_KEYWORDS = {
  fintech: ['fintech', 'finance', 'payments', 'upi', 'banking', 'investing', 'stock', 'trading'],
  edtech: ['edtech', 'education', 'learning', 'students', 'student', 'campus', 'teaching', 'course', 'exam'],
  'developer tools': ['developer tools', 'devtools', 'api', 'open source', 'sdk'],
  'b2b saas': ['saas', 'b2b', 'dashboard', 'admin panel', 'erp', 'crm'],
  consumer: ['consumer', 'social', 'app users', 'b2c'],
  'food delivery': ['food', 'restaurant', 'mess', 'canteen'],
  'quick commerce': ['grocery', 'quick commerce', 'delivery'],
  'e-commerce': ['e-commerce', 'ecommerce', 'shopping', 'marketplace', 'seller'],
  mobility: ['mobility', 'ride', 'transport', 'travel'],
  health: ['health', 'fitness', 'wellness', 'medical'],
  ai: [' ai ', 'artificial intelligence', 'llm', 'machine learning', 'ml '],
  'hr tech': ['hr', 'hiring', 'payroll', 'recruit'],
  'indic languages': ['hindi', 'telugu', 'tamil', 'regional language', 'indian languages', 'language learning', 'english speaking'],
  audio: ['audio', 'podcast', 'music'],
  ev: ['electric vehicle', ' ev ', 'battery'],
  'home services': ['home services', 'hostel', 'housing', 'property']
};
const INSTITUTE_ALIASES = [
  [/indian institute of technology,?\s*(bombay|delhi|madras|kanpur|kharagpur|roorkee|guwahati|hyderabad|bhu)/i, m => 'IIT ' + cap(m[1])],
  [/\biit[\s-]*(bombay|delhi|madras|kanpur|kharagpur|roorkee|guwahati|hyderabad|bhu)\b/i, m => 'IIT ' + cap(m[1])],
  [/\bbits\b.*pilani|birla institute of technology and science/i, () => 'BITS Pilani'],
  [/\bnit\s+(\w+)|national institute of technology,?\s*(\w+)/i, m => 'NIT ' + cap(m[1] || m[2])],
  [/\biiit\s*(\w+)?/i, m => 'IIIT' + (m[1] ? ' ' + cap(m[1]) : '')],
  [/\biim\s+(\w+)/i, m => 'IIM ' + cap(m[1])],
  [/amity university[,\s]*(\w+)?/i, m => 'Amity University' + (m[1] && !/^(b|m)\.?tech/i.test(m[1]) ? ', ' + cap(m[1]) : '')],
  [/stanford/i, () => 'Stanford University'], [/carnegie mellon/i, () => 'Carnegie Mellon University'],
  [/vit\b|vellore institute/i, () => 'VIT'], [/manipal/i, () => 'Manipal Institute of Technology'],
  [/andhra university/i, () => 'Andhra University'], [/gitam/i, () => 'GITAM University']
];
const CITIES = ['Bengaluru', 'Bangalore', 'Hyderabad', 'Mumbai', 'Pune', 'Chennai', 'Delhi', 'Gurugram', 'Gurgaon',
  'Noida', 'Kolkata', 'Visakhapatnam', 'Vizag', 'Raipur', 'Jaipur', 'Ahmedabad', 'Kochi', 'Remote'];
const CITY_NORMAL = { bangalore: 'Bengaluru', gurgaon: 'Gurugram', vizag: 'Visakhapatnam' };

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; }
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function uniq(a) { return [...new Set(a.filter(Boolean))]; }

function findName(lines) {
  for (const l of lines.slice(0, 6)) {
    const t = l.trim();
    if (/^[A-Za-z][A-Za-z.'\s]{2,40}$/.test(t) && t.split(/\s+/).length <= 4 && !/resume|curriculum|vitae|profile/i.test(t)) return t;
  }
  return '';
}

function findEducation(text) {
  const out = [];
  for (const line of text.split('\n')) {
    for (const [re, fmt] of INSTITUTE_ALIASES) {
      const m = line.match(re);
      if (m) out.push(fmt(m).trim());
    }
  }
  return uniq(out);
}

// ---------- companies: only real employers, never tools or products ----------
// Old bug: searching the WHOLE CV for "Google" matched "Google OAuth", and "Postman" matched the tools list.
// Fix: read only the Experience section, and only short "name-like" lines inside it (not bullet sentences).
const SECTION_HEADS = /^(work\s+)?(experience|employment|internships?|professional experience|work history|projects?|skills|technical skills|education|certifications?|achievements|awards|publications|activities|interests|summary|objective|languages|extra.?curricular|positions? of responsibility)\b/i;
const EXPERIENCE_HEAD = /^(work\s+experience|experience|professional experience|employment( history)?|work history|internships?)\b/i;
const ROLE_WORDS = /\b(developer|engineer|intern|internship|designer|manager|analyst|consultant|lead|architect|contract|freelance|full[- ]?time|part[- ]?time|trainee|associate|founder|co-?founder|scientist|specialist|executive|officer|assistant|head|director)\b/i;
const MONTHS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*\d{4}|\b(19|20)\d{2}\s*[-–]\s*((19|20)\d{2}|present|current)/i;
const PLACE_WORDS = /\b(remote|on-?site|hybrid|india)\b/i;

function experienceSection(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const start = lines.findIndex(l => EXPERIENCE_HEAD.test(l) && l.split(/\s+/).length <= 4);
  if (start === -1) return null;                       // no Experience heading found
  const out = [];
  for (const l of lines.slice(start + 1)) {
    if (SECTION_HEADS.test(l) && l.split(/\s+/).length <= 4 && !EXPERIENCE_HEAD.test(l)) break; // next section
    out.push(l);
  }
  return out;
}

// Is this line just a company name? Short, starts with a capital, not a sentence, not a role/date/place.
function looksLikeCompany(l) {
  const words = l.split(/\s+/);
  return words.length <= 5 && /^[A-Z0-9]/.test(l) && !/[.:%]$/.test(l) && !/[:|]/.test(l)
    && !ROLE_WORDS.test(l) && !MONTHS.test(l) && !PLACE_WORDS.test(l) && !/technolog(y|ies)\s*\/|skills used|tools used/i.test(l)
    && !/university|institute|college|school/i.test(l);
}

function findCompanies(text) {
  const lines = experienceSection(text);
  if (!lines) return []; // no Experience section: better to find nothing than to guess wrong (user can add)
  const out = [];
  for (const l of lines) {
    // Format A: "Software Engineer Intern, Flipkart" / "Intern at Flipkart" / "Intern | Flipkart" / "Intern - Flipkart"
    const m = l.match(/^(.{3,60}?)\s*(?:,|\bat\b|\||\s[-–—]\s)\s*([A-Z][^,|]{1,40})$/);
    if (m && ROLE_WORDS.test(m[1]) && !ROLE_WORDS.test(m[2]) && !MONTHS.test(m[2])) {
      out.push(m[2].replace(/\s*(private limited|pvt\.?\s*ltd\.?)\s*$/i, '').trim());
      continue;
    }
    // Format B: company name on its own line (like "Clause & Claws" under the role line)
    if (looksLikeCompany(l)) out.push(l.replace(/\s*(private limited|pvt\.?\s*ltd\.?)\s*$/i, '').trim());
  }
  return uniq(out);
}

function findSkills(text) {
  return SKILLS.filter(s => new RegExp('(^|[^a-z])' + esc(s.toLowerCase()) + '([^a-z]|$)', 'i').test(text));
}

function findInterests(text) {
  // whole-word matching, with emails/links removed first ("example.com" must not mean "exam")
  const t = ' ' + text.toLowerCase().replace(/\S+@\S+|\S+\.(com|in|io|ai|dev)\S*/g, ' ') + ' ';
  return Object.entries(SECTOR_KEYWORDS)
    .filter(([, kws]) => kws.some(k => new RegExp('(^|[^a-z])' + esc(k.trim()) + 's?([^a-z]|$)').test(t)))
    .map(([s]) => s);
}

function findCities(text) {
  return uniq(CITIES.filter(c => new RegExp('\\b' + c + '\\b', 'i').test(text)).map(c => CITY_NORMAL[c.toLowerCase()] || c));
}

// Main entry: cvText from the PDF, answers from the form
function extractProfile(cvText = '', answers = {}) {
  const text = (cvText || '').replace(/\r/g, '');
  const lines = text.split('\n').filter(l => l.trim());
  const extra = [answers.interests, answers.lookingFor, answers.about].filter(Boolean).join('\n');
  const email = (text.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0];
  const links = uniq((text.match(/(https?:\/\/[^\s)]+|(?:github|linkedin|behance|dribbble)\.com\/[^\s)]+)/gi) || []));
  return {
    name: answers.name || findName(lines),
    email,
    links,
    education: findEducation(text + '\n' + (answers.education || '')),
    companies: findCompanies(text),
    skills: findSkills(text + '\n' + extra),
    interests: uniq([...findInterests(text + '\n' + extra)]),
    cities: uniq([...findCities(answers.cities || ''), ...findCities(text)]),
    roleWanted: answers.lookingFor || '',
    role: answers.role || '',     // onboarding choice: software | product | design | data | growth | other
    level: answers.level || '',   // onboarding choice: student | early | mid | senior
    highlight: answers.highlight || '' // one thing the user is proud of, in their own words
  };
}

module.exports = { extractProfile, SKILL_TO_TAGS, SECTOR_KEYWORDS };
