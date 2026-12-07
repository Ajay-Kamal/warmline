"""
Imports the Talent Acquisition spreadsheet into data/startups.json.

  python3 scripts/import_talent_db.py path/to/Talent_Acquisition_Database.xlsx

What it does, step by step:
1. Reads every row (one row = one talent-acquisition person at a company).
2. Groups people by company, so each company appears once with all its recruiters.
3. Derives the email domain from the company website (http://www.gokwik.co/ -> gokwik.co).
4. Maps the spreadsheet's industry ("Company Niche") to the sectors and work tags the matcher uses.
5. Classifies each company: startup/product company, or staffing / consulting / government / institution.
   Only startups go into the recommendation pool; the rest are kept but marked inPool=false, with a reason.
6. Merges with the hand-built founder database (same company = one record with founders + talent team).
Re-running it is safe: hand-built founder records are never overwritten.
"""
import json, re, sys, collections
from urllib.parse import urlparse
import openpyxl

SRC = sys.argv[1] if len(sys.argv) > 1 else 'Talent_Acquisition_Database.xlsx'
DB = 'data/startups.json'

NICHE = {  # spreadsheet industry -> (sectors, tags)
    'Information Technology & Services': (['b2b saas'], ['web', 'backend']),
    'Computer Software': (['b2b saas'], ['web', 'backend']),
    'Internet': (['consumer'], ['mobile', 'web', 'design']),
    'Online Media': (['media', 'consumer'], ['mobile', 'web', 'video']),
    'Financial Services': (['fintech'], ['mobile', 'backend', 'web']),
    'Banking': (['fintech'], ['backend', 'web']),
    'Insurance': (['fintech', 'insurance'], ['web', 'mobile']),
    'E-learning': (['edtech', 'consumer'], ['mobile', 'web', 'video']),
    'Education Management': (['edtech'], ['web', 'mobile']),
    'Higher Education': (['edtech'], ['web']),
    'Hospital & Health Care': (['health'], ['mobile', 'web']),
    'Health, Wellness & Fitness': (['health', 'consumer'], ['mobile', 'design']),
    'Medical Practice': (['health'], ['web']), 'Medical Devices': (['health', 'hardware'], ['embedded']),
    'Pharmaceuticals': (['health'], ['data']), 'Biotechnology': (['health'], ['data']),
    'Computer & Network Security': (['security', 'b2b saas'], ['backend', 'devops']),
    'Computer Games': (['gaming', 'consumer'], ['mobile', 'design']),
    'Entertainment': (['entertainment', 'consumer'], ['mobile', 'video']),
    'Media Production': (['entertainment'], ['video']),
    'Hospitality': (['travel', 'consumer'], ['mobile', 'web']),
    'Consumer Services': (['consumer'], ['mobile', 'web']),
    'Food & Beverages': (['food delivery', 'consumer'], ['mobile']),
    'Retail': (['e-commerce', 'consumer'], ['mobile', 'web']),
    'Apparel & Fashion': (['e-commerce', 'consumer'], ['mobile', 'design']),
    'Consumer Goods': (['d2c', 'consumer'], ['web']),
    'Wholesale': (['e-commerce', 'b2b marketplace'], ['web']),
    'Transportation/trucking/railroad': (['logistics', 'mobility'], ['backend', 'mobile']),
    'Warehousing': (['logistics'], ['backend']),
    'Automotive': (['mobility', 'ev'], ['mobile', 'embedded']),
    'Real Estate': (['proptech'], ['web', 'mobile']),
    'Marketing & Advertising': (['adtech', 'marketing'], ['web', 'data']),
    'Design': (['design'], ['design']),
    'Renewables & Environment': (['climate', 'ev'], ['web']),
    'Farming': (['agritech'], ['mobile']),
    'Semiconductors': (['hardware'], ['embedded']), 'Computer Hardware': (['hardware'], ['embedded']),
    'Electrical/electronic Manufacturing': (['hardware'], ['embedded']),
    'Mechanical Or Industrial Engineering': (['manufacturing'], ['embedded']),
    'Aviation & Aerospace': (['aerospace'], ['embedded']),
    'Telecommunications': (['telecom'], ['backend']),
    'Venture Capital & Private Equity': (['vc'], []),
    'Human Resources': (['hr tech', 'b2b saas'], ['web', 'backend']),
    'Research': (['research'], ['data']),
    'Legal Services': (['legaltech'], ['web']), 'Accounting': (['fintech'], ['web']), 'Furniture': (['d2c'], ['design']),
}

def classify(name, niche):
    n = name.lower()
    if niche == 'Staffing & Recruiting' or re.search(r'staffing|randstad|manpower|recruit|russell tobin|outsourc|offshore services|business solutions', n):
        return 'staffing', 'Staffing or recruitment agency, not a product company'
    if niche == 'Government Administration':
        return 'government', 'Government body'
    if niche == 'Management Consulting' or re.search(r'consult', n):
        return 'consulting', 'Consulting or services firm'
    if re.search(r'universit|college|institute|school', n):
        return 'institution', 'University or school'
    return 'startup', ''

def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
def domain(url):
    if not url: return ''
    h = urlparse(url if '://' in url else 'http://' + url).netloc.lower()
    return re.sub(r'^www\.', '', h).split(':')[0]
CITY_FIX = {'gurgaon': 'Gurugram', 'new delhi': 'Delhi', 'bangalore': 'Bengaluru', 'bombay': 'Mumbai'}
def city(loc):
    c = str(loc or '').split(',')[0].strip()
    return CITY_FIX.get(c.lower(), c) if c and c.lower() not in ('india', 'none', 'nan') else ''
def clean_name(n): return re.sub(r'\s+(Pvt\.?\s*Ltd\.?|Private Limited|Inc\.?)$', '', str(n).strip(), flags=re.I)

def main():
    wb = openpyxl.load_workbook(SRC, read_only=True)
    rows = [r for r in wb.worksheets[0].iter_rows(values_only=True)][1:]
    groups = collections.OrderedDict()
    for r in rows:
        if not r or not r[0] or not r[3] or str(r[3]).strip() in ('N/A', 'NA', '-'):
            continue
        groups.setdefault(clean_name(r[3]), []).append(r)

    db = json.load(open(DB))
    for s in db:  # hand-built records: people are founders
        if 'people' not in s:
            s['people'] = [dict(p, kind='founder') for p in s.pop('founders', [])]
        s.setdefault('type', 'startup'); s.setdefault('inPool', True); s.setdefault('origin', 'hand-built')
    by_key = {}
    for s in db:
        by_key[s['name'].lower()] = s; by_key[s['domain']] = s

    added = merged = 0
    for name, rs in groups.items():
        first = rs[0]
        dom = domain(first[6])
        niche = next((r[11] for r in rs if r[11]), None)
        sectors, tags = NICHE.get(niche, (['b2b saas'], ['web']))
        cities = collections.Counter(city(r[10]) for r in rs if city(r[10]))
        talent = [{
            'name': str(r[0]).strip(), 'role': str(r[1] or 'Talent Acquisition').strip(), 'kind': 'talent',
            'linkedin': r[2] or '', 'education': [], 'pastCompanies': []
        } for r in rs]
        rec = by_key.get(name.lower()) or by_key.get(dom)
        if rec:  # merge talent team into an existing hand-built company
            known = {p['name'].lower() for p in rec['people']}
            rec['people'] += [t for t in talent if t['name'].lower() not in known]
            rec.setdefault('linkedin', first[7] or ''); rec.setdefault('website', first[6] or '')
            merged += 1
            continue
        typ, why_out = classify(name, niche)
        db.append({
            'id': slug(name), 'name': name, 'domain': dom, 'website': first[6] or '', 'linkedin': first[7] or '',
            'twitter': first[9] or '', 'city': cities.most_common(1)[0][0] if cities else '', 'founded': None,
            'sectors': sectors, 'tags': tags, 'niche': niche or '', 'stage': '',
            'what': '', 'whyFit': '', 'source': first[6] or first[7] or '', 'factsChecked': False,
            'type': typ, 'inPool': typ == 'startup' and bool(dom), 'excludedBecause': why_out or ('' if dom else 'No website, so no email domain'),
            'origin': 'talent-db', 'people': talent
        })
        by_key[name.lower()] = db[-1]
        added += 1

    # keep ids unique
    seen = collections.Counter()
    for s in db:
        seen[s['id']] += 1
        if seen[s['id']] > 1: s['id'] = f"{s['id']}-{seen[s['id']]}"
    json.dump(db, open(DB, 'w'), indent=1, ensure_ascii=False)
    pool = [s for s in db if s['inPool']]
    print(f'companies: {len(db)} (added {added}, merged into existing {merged})')
    print(f'in recommendation pool: {len(pool)} | excluded:', dict(collections.Counter(s["type"] for s in db if not s["inPool"])))
    print('people:', sum(len(s['people']) for s in db), dict(collections.Counter(p['kind'] for s in db for p in s['people'])))

if __name__ == '__main__':
    main()
