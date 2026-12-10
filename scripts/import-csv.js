#!/usr/bin/env node
// Import a scheme directory CSV into schemes.json.
//   usage:  node scripts/import-csv.js path/to/updated_data.csv
// Columns expected: scheme_name, slug, details, benefits, eligibility, application, documents, level, schemeCategory, (blank), tags
// Safe to re-run: previously imported rows (source:"csv") are replaced; curated / admin-added schemes are kept untouched.
const fs = require('fs');
const path = require('path');

const csvPath = process.argv[2];
if (!csvPath || !fs.existsSync(csvPath)) { console.error('usage: node scripts/import-csv.js <file.csv>'); process.exit(1); }
const OUT = path.join(__dirname, '..', 'schemes.json');

/* ---------------- RFC-4180 CSV parser (handles quotes, embedded newlines, BOM) ---------------- */
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/* ---------------- cleaning ---------------- */
const clean = s => String(s == null ? '' : s).replace(/[\uFEFF\u200B\u200E\u200F]/g, '').replace(/\\ufeff/gi, '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const ABBR = new Set(['rs', 'no', 'nos', 'dr', 'sh', 'smt', 'mr', 'mrs', 'ms', 'sr', 'jr', 'vs', 'etc', 'approx', 'i.e', 'e.g', 'viz', 'st', 'govt', 'dept', 'min', 'max', 'sq', 'km', 'w.e.f', 'ref', 'ex', 'inr', 'pvt', 'ltd', 'co', 'u/s', 'dt']);
function splitItems(text, max = 12, minLen = 25) {
  const t = clean(text); if (!t) return [];
  const out = []; let start = 0;
  const re = /([.;!?])\s+(?=[A-Z₹•(\d"“‘'])/g; let m;
  while ((m = re.exec(t))) {
    const before = t.slice(start, m.index).split(/\s+/).pop().replace(/[()"']/g, '').toLowerCase();
    if (m[1] === '.' && (ABBR.has(before) || /^[a-z]$/i.test(before) || /^\d+$/.test(before) || /^\d{1,2}(st|nd|rd|th)$/.test(before))) continue;
    out.push(t.slice(start, m.index + 1).trim()); start = m.index + m[0].length;
  }
  out.push(t.slice(start).trim());
  const merged = [];
  for (const it of out.filter(Boolean)) { if (merged.length && (it.length < minLen || merged[merged.length - 1].length < 12)) merged[merged.length - 1] += ' ' + it; else merged.push(it); }
  if (merged.length > max) { const head = merged.slice(0, max - 1); head.push(merged.slice(max - 1).join(' ')); return head; }
  return merged;
}
function splitSteps(text) {
  const t = clean(text); if (!t) return [];
  const re = /Step[\s-]*0?\d+\s*[:.\-–)]?\s*/gi;
  if ((t.match(re) || []).length >= 2) {
    const parts = t.split(re).map(x => x.trim()).filter(Boolean);
    return parts.slice(0, 25).map(x => x.length > 700 ? x.slice(0, 697) + '…' : x);
  }
  return splitItems(t, 14, 30);
}

/* ---------------- categories (merge the ones that contain commas) ---------------- */
const CAT_MAP = [
  ['Agriculture,Rural & Environment', 'Agriculture'], ['Banking,Financial Services and Insurance', 'Banking'], ['Business & Entrepreneurship', 'Business'],
  ['Education & Learning', 'Education'], ['Health & Wellness', 'Health'], ['Housing & Shelter', 'Housing'], ['Public Safety,Law & Justice', 'Safety'],
  ['Science, IT & Communications', 'Science'], ['Skills & Employment', 'Employment'], ['Social welfare & Empowerment', 'Welfare'], ['Sports & Culture', 'Sports'],
  ['Transport & Infrastructure', 'Transport'], ['Travel & Tourism', 'Tourism'], ['Utility & Sanitation', 'Utility'], ['Women and Child', 'Women & Child']
];
function parseCategories(s) {
  const norm = clean(s).replace(/\s*,\s*/g, ',').toLowerCase(); const found = [];
  for (const [raw, key] of CAT_MAP) { const r = raw.replace(/\s*,\s*/g, ',').toLowerCase(); const i = norm.indexOf(r); if (i >= 0) found.push([i, key]); }
  const keys = found.sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return keys.length ? [...new Set(keys)] : ['Welfare'];
}

/* ---------------- state detection ---------------- */
const STATES = {
  'Andhra Pradesh': /\bAndhra Pradesh\b/, 'Arunachal Pradesh': /\bArunachal\b/, 'Assam': /\bAssam\b/, 'Bihar': /\bBihar\b/, 'Chhattisgarh': /\bChhattisgarh\b/, 'Goa': /\bGoa\b/,
  'Gujarat': /\bGujarat\b/, 'Haryana': /\bHaryana\b/, 'Himachal Pradesh': /\bHimachal\b/, 'Jharkhand': /\bJharkhand\b/, 'Karnataka': /\bKarnataka\b/, 'Kerala': /\bKerala\b/,
  'Madhya Pradesh': /\bMadhya Pradesh\b/, 'Maharashtra': /\bMaharashtra\b/, 'Manipur': /\bManipur\b/, 'Meghalaya': /\bMeghalaya\b/, 'Mizoram': /\bMizoram\b/, 'Nagaland': /\bNagaland\b/,
  'Odisha': /\b(Odisha|Orissa)\b/, 'Punjab': /\bPunjab\b(?! National)/, 'Rajasthan': /\bRajasthan\b/, 'Sikkim': /\bSikkim\b/, 'Tamil Nadu': /\bTamil ?Nadu\b/, 'Telangana': /\bTelangana\b/,
  'Tripura': /\bTripura\b/, 'Uttar Pradesh': /\bUttar Pradesh\b/, 'Uttarakhand': /\bUttarakhand\b/, 'West Bengal': /\bWest Bengal\b/, 'Delhi': /\bDelhi\b/,
  'Jammu & Kashmir': /\bJammu\s*(&|and)\s*Kashmir\b/, 'Ladakh': /\bLadakh\b/, 'Puducherry': /\bPuducherry\b|\bPondicherry\b/, 'Chandigarh': /\bChandigarh\b/,
  'Andaman & Nicobar Islands': /\bAndaman\b/, 'Lakshadweep': /\bLakshadweep\b/, 'Dadra & Nagar Haveli and Daman & Diu': /\b(Dadra|Daman)\b/
};
function detectState(name, details, elig) {
  const score = {};
  for (const [s, re] of Object.entries(STATES)) {
    let v = 0;
    if (re.test(name)) v += 6;
    if (re.test(details.slice(0, 350))) v += 3;
    if (re.test(elig.slice(0, 350))) v += 2;
    const rx = new RegExp('(resid\\w+|domicile|native|permanent|belong\\w*|citizen)\\s+(of|in|to)\\s+(the\\s+)?(state\\s+of\\s+)?' + re.source, 'i');
    if (rx.test(elig)) v += 5;
    if (v === 0 && re.test(details)) v += 1;
    if (v) score[s] = v;
  }
  const e = Object.entries(score).sort((a, b) => b[1] - a[1]);
  return e.length ? e[0][0] : null;
}

/* ---------------- documents -> verifiable keys ---------------- */
const DOC_RX = {
  aadhaar: /aadhaar|aadhar|आधार/i, pan: /\bPAN\b/, voter: /voter\s*(id|card)|\bEPIC\b|election\s*(id|card)/i, bank: /bank\s*(account|passbook|pass book|details|statement)|passbook|pass book/i,
  income: /income\s*(certificate|proof)|certificate of income/i, caste: /caste\s*certificate|community\s*certificate|tribe\s*certificate/i,
  domicile: /domicile|resident(ial)?\s*(proof|certificate)|residence\s*(proof|certificate)|resident proof|proof of residence/i,
  marksheet: /mark\s*-?sheet|marks?\s*card|transcript|report card/i, land: /land\s*(record|document|ownership|holding|details)|7\s*\/\s*12|\b8\s*-?\s*A\b|khasra|khatauni|patta|jamabandi/i,
  ration: /ration\s*card/i, age_proof: /(birth|age)\s*(certificate|proof)|date of birth|school leaving|birth proof/i, disability: /disabilit\w*\s*certificate|\budid\b|handicap\w*\s*certificate/i,
  vending: /vending\s*certificate|letter of recommendation/i, elec_bill: /electricity\s*bill|light bill|power bill/i, photo: /passport[\s-]*size\s*photo|photograph|passport photo/i
};
const docKeys = txt => Object.keys(DOC_RX).filter(k => DOC_RX[k].test(txt));

/* ---------------- eligibility criteria (heuristic; used only for soft matching) ---------------- */
const toNum = (s, unit) => { let n = parseFloat(String(s).replace(/,/g, '')); if (!isFinite(n)) return null; if (/lakh|lac/i.test(unit || '')) n *= 100000; return Math.round(n); };
function extractCriteria(name, details, elig) {
  const c = {}; const e = elig + ' ' + name; const low = e.toLowerCase();
  if (/\b(mahila|women|woman|girl|beti|kanya|ladli|lado|widow|vidhwa|dikri|sukanya|laxmi|lakshmi)\b/i.test(name) && !/\b(men|male|boys?)\b/i.test(name)) c.gender = 'Female';
  else if (/(applicant|beneficiar\w*|candidate|person)\s+(should|must|has to|shall|needs to)\s+be\s+(a\s+)?(woman|female|girl|widow)/i.test(elig) && !/\b(male|men)\b/i.test(elig)) c.gender = 'Female';
  let m;
  const ageTxt = splitItems(elig, 40, 1).filter(x => /\b(age|aged|years?\s+old|years?\s+of\s+age)\b/i.test(x)).join(' ');
  if ((m = /(?:aged?|age)\s*(?:of|between|from|limit)?\s*(?:is\s*)?(\d{1,2})\s*(?:years?)?\s*(?:to|and|-|–)\s*(\d{1,2})\s*years?/i.exec(ageTxt)) && +m[1] < +m[2] && +m[2] <= 100) { c.minAge = +m[1]; c.maxAge = +m[2]; }
  else {
    // minimum: "not less than 20 years", "at least 18", "above 60", "60 years and above"
    if ((m = /(?:not\s+(?:be\s+)?less\s+than|at\s+least|minimum\s+age(?:\s+of)?|above|over|completed|attained|more\s+than)\s*(?:the\s+age\s+of\s*)?(\d{1,2})\s*years?/i.exec(ageTxt)) || (m = /(\d{1,2})\s*years?\s*(?:of age\s*)?(?:and|or)\s*(?:above|more|older|onwards)/i.exec(ageTxt))) { if (+m[1] >= 5 && +m[1] <= 80) c.minAge = +m[1]; }
    // maximum: "not more than 40", "below 35", "not exceed 45", "up to 30"
    if ((m = /(?:not\s+(?:be\s+)?(?:more\s+than|older\s+than|above|exceed\w*)|below|under|upto|up\s+to|maximum\s+age(?:\s+of)?|before\s+attaining)\s*(?:the\s+age\s+of\s*)?(\d{1,2})\s*years?/i.exec(ageTxt))) { if (+m[1] >= 10 && +m[1] <= 100 && (!c.minAge || +m[1] > c.minAge)) c.maxAge = +m[1]; }
  }
  if ((c.minAge || c.maxAge) && /relax|exempt|except|in case of|however|provided|for\s+(?:sc|st|obc|women|woman|widow|disabled|pwd|differently)/i.test(ageTxt)) c.ageSoft = true;
  if ((m = /income[^.]{0,90}?(?:less than|not exceed(?:ing)?|below|up to|upto|within|under|maximum(?: of)?|does not exceed|should not be more than|not more than)\s*(?:rs\.?|₹|inr)?\s*([\d,]+(?:\.\d+)?)\s*(lakh|lac)?/i.exec(elig))) { const n = toNum(m[1], m[2]); if (n && n >= 10000) c.maxIncome = n; const all = [...elig.matchAll(/income[^.]{0,90}?(?:less than|not exceed(?:ing)?|below|up to|upto|within|under|maximum(?: of)?|not more than)\s*(?:rs\.?|₹|inr)?\s*([\d,]+(?:\.\d+)?)\s*(lakh|lac)?/gi)].map(x => toNum(x[1], x[2])); if (new Set(all).size > 1 || /relax|except|different limit|for\s+(?:sc|st|obc|women|disabled)/i.test(elig)) c.incomeSoft = true; }
  const castes = new Set();
  if (/belong(?:s|ing)?\s+to[^.]{0,60}\b(scheduled caste|SC\b)/i.test(e) || /\bSC\s*(?:\/|and|&)\s*ST\b/.test(name) || /\bSC\b/.test(name)) castes.add('SC');
  if (/belong(?:s|ing)?\s+to[^.]{0,60}\b(scheduled tribe|ST\b)/i.test(e) || /\bST\b/.test(name) || /tribal|adivasi|janjati/i.test(name)) castes.add('ST');
  if (/belong(?:s|ing)?\s+to[^.]{0,60}\b(OBC|other backward|SEBC|backward class)/i.test(e) || /\bOBC\b|backward class/i.test(name)) castes.add('OBC');
  if (castes.size) { c.castes = [...castes]; c.castesExclusive = /belong(?:s|ing)?\s+to/i.test(elig) || /\b(SC|ST|OBC)\b/.test(name); }
  if (/\b(student|studying|pursuing|enrolled|scholarship|class\s*\d+|school|college|admission)\b/i.test(name + ' ' + elig.slice(0, 300))) c.student = true;
  if (/\b(farmer|kisan|agricultur\w+|cultivator|krishi|crop)\b/i.test(name + ' ' + elig.slice(0, 300))) c.farmer = true;
  if (/\b(disab\w+|divyang|handicap\w*|differently abled|pwd|blind|deaf)\b/i.test(name + ' ' + elig.slice(0, 300))) c.disability = true;
  if (/\b(bpl|below poverty|poor famil|economically weaker|\bEWS\b)/i.test(name + ' ' + elig)) c.bpl = true;
  if (/\b(senior citizens?|old age|elderly|aged persons?|vridh)\b/i.test(name + ' ' + elig.slice(0, 300))) c.senior = true;
  return c;
}

/* ---------------- main ---------------- */
const rows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
const head = rows.shift().map(h => clean(h));
const ix = k => head.indexOf(k);
const need = ['scheme_name', 'slug', 'details', 'benefits', 'eligibility', 'application', 'documents', 'level', 'schemeCategory', 'tags'];
for (const k of need) if (ix(k) < 0) { console.error('Missing column:', k); process.exit(1); }

const existing = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { updated: '', schemes: [] };
const kept = existing.schemes.filter(s => s.source !== 'csv');            // curated + admin-added
// the hand-written schemes also belong to the newer, finer categories used by the directory
const EXTRA_CATS = { mudra: ['Business', 'Banking'], standup: ['Business'], svanidhi: ['Business'], vishwakarma: ['Business'], pmjdy: ['Banking'], ssy: ['Banking'], apy: ['Banking', 'Welfare'], 'pmjjby-pmsby': ['Banking'], 'surya-ghar': ['Utility'], mgnrega: ['Employment', 'Welfare'], pmkvy: ['Employment'], 'pm-ssy': ['Utility'], gobardhan: ['Utility', 'Agriculture'], 'vahli-dikri': ['Women & Child'], ssy_: [] };
kept.forEach(s => { s.featured = true; if (s.level === 'gujarat' && !s.state) s.state = 'Gujarat'; s.categories = [...new Set([s.category, ...(s.categories || []), ...(EXTRA_CATS[s.id] || [])])]; });
const norm = s => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keptIds = new Set(kept.map(s => s.id)), keptNames = new Set(kept.map(s => norm(s.name)));
// CSV rows that are the same programme as one of the hand-written entries (curated copy wins: it has 2026 notes + translations)
const ALIAS = { apy: 'apy', pmv: 'vishwakarma', pmsgmb: 'surya-ghar', sui: 'standup', vdy: 'vahli-dikri', 'pm-kisan': 'pm-kisan', pmuy: 'pmuy', pmjdy: 'pmjdy', pmfby: 'pmfby', 'pmay-u': 'pmay-u', 'pm-svanidhi': 'svanidhi', 'ab-pmjay': 'pmjay', pmuy2: 'pmuy' };

const seen = new Set(), imported = [], skipped = { dupSlug: 0, curated: 0, noName: 0 };
for (const r of rows) {
  if (r.length < 8) continue;
  const g = k => r[ix(k)] || '';
  const name = clean(g('scheme_name')).replace(/^"+|"+$/g, '').trim();
  let slug = clean(g('slug')).toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!name || !slug) { skipped.noName++; continue; }
  if (ALIAS[slug] || keptNames.has(norm(name))) { skipped.curated++; continue; }
  if (seen.has(slug)) { skipped.dupSlug++; continue; }
  seen.add(slug); if (keptIds.has(slug)) slug = 'csv-' + slug;
  const details = clean(g('details')), benefits = clean(g('benefits')), elig = clean(g('eligibility')), appl = clean(g('application')), docsTxt = clean(g('documents')).replace(/\s*Any other documents? as required\s*$/i, '');
  const isCentral = /^central$/i.test(clean(g('level')));
  const state = isCentral ? null : detectState(name, details, elig);
  const cats = parseCategories(g('schemeCategory'));
  const tags = clean(g('tags')).split(/\s*,\s*/).filter(Boolean).slice(0, 12);
  imported.push({
    id: slug, source: 'csv', name, ministry: '', level: isCentral ? 'central' : (state === 'Gujarat' ? 'gujarat' : 'state'), state,
    category: cats[0], categories: cats, status: 'ongoing', description: details,
    benefits: splitItems(benefits, 12), eligibility: splitItems(elig, 14), apply: splitSteps(appl),
    documents: docKeys(docsTxt), documentsText: docsTxt, tags, criteria: extractCriteria(name, details, elig),
    link: 'https://www.myscheme.gov.in/schemes/' + slug, launched: ''
  });
}
const all = [...kept, ...imported];
fs.writeFileSync(OUT + '.tmp', JSON.stringify({ updated: new Date().toISOString().slice(0, 10), schemes: all }));
fs.renameSync(OUT + '.tmp', OUT);

/* ---------------- report ---------------- */
const by = (arr, f) => arr.reduce((a, x) => (a[f(x)] = (a[f(x)] || 0) + 1, a), {});
console.log(`Read ${rows.length} rows -> imported ${imported.length}, kept ${kept.length} curated, total ${all.length}`);
console.log('Skipped:', skipped);
console.log('Level:', by(imported, s => s.level));
console.log('State schemes with NO state found:', imported.filter(s => s.level === 'state' && !s.state).length);
console.log('Categories:', by(imported.flatMap(s => s.categories), x => x));
console.log('With >=1 verifiable doc:', imported.filter(s => s.documents.length).length, '| no apply steps:', imported.filter(s => !s.apply.length).length, '| no benefits:', imported.filter(s => !s.benefits.length).length);
console.log('Criteria found -> gender:', imported.filter(s => s.criteria.gender).length, 'age:', imported.filter(s => s.criteria.minAge || s.criteria.maxAge).length, 'income:', imported.filter(s => s.criteria.maxIncome).length, 'caste:', imported.filter(s => s.criteria.castes).length);
console.log('File size:', (fs.statSync(OUT).size / 1048576).toFixed(1), 'MB');
