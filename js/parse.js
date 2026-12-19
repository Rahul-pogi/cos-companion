// Turns a pasted recap into separate fields. No database or screen code in here.
const HEADINGS = [
  ['happened', /what happened|summary|the story so far|events/],
  ['leads', /new leads?|leads?(?: and rumou?rs)?|new rumou?rs/],
  ['people', /new people(?: met)?|people(?: met)?|new npcs?|npcs?(?: met)?/],
  ['cliffhanger', /cliff-?\s?hanger/],
  ['dmNote', /(?:dm|gm|dungeon master)(?:['’]?s)? notes?/],
  ['number', /session(?: number| no\.?)?/],
  ['date', /(?:session )?date/],
  ['title', /(?:short )?title/]
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const strip = s => s.replace(/^\s*(?:#{1,6}\s+|>\s+)/, '').replace(/\*\*|__/g, '').trim();
export const unbullet = s => s.replace(/^\s*(?:[-*•–—▪◦·]\s+|[•▪◦·]|\d{1,2}[.)]\s+)/, '').trim();
export const lines = s => (s || '').split(/\r?\n/).map(unbullet).filter(Boolean);
const isNothing = s => /^(?:none|nothing|n\/?a|nil|no one|nobody|[-–—])(?: new| this (?:time|session))?\.?$/i.test(s);
export const listItems = s => lines(s).map(l => l.replace(/\*\*|__/g, '')).filter(l => !isNothing(l));

// Used to spot duplicates: ignores capitals, accents, punctuation and a leading "the".
export const normal = s => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(?:the|a|an) /, '');

// "Marta - runs the mill" -> { name: 'Marta', notes: 'runs the mill' }
export function splitPerson(line) {
  const m = line.match(/^(.{1,80}?)(?:\s+[-–—]+\s+|\s*[:–—]\s*|\s*,\s+|\s+\()(.+)$/);
  if (!m) return { name: line.trim(), notes: '' };
  let notes = m[2].trim();
  if (notes.endsWith(')') && !notes.includes('(')) notes = notes.slice(0, -1);
  return { name: m[1].trim(), notes };
}

// One entry per person. "Marta, Tobin, Old Wen" on one line is three people;
// "Marta, the miller" is one person with a note.
export function peopleFrom(text) {
  return listItems(text).flatMap(line => {
    const parts = line.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean);
    const allNames = parts.length > 1 && parts.every(x => /^\p{Lu}[\p{L}'’.-]*(?: \p{Lu}[\p{L}'’.-]*){0,3}$/u.test(x));
    return allNames ? parts.map(name => ({ name, notes: '' })) : [splitPerson(line)];
  });
}

export function parseDate(text) {
  const t = (text || '').toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1');
  let y, mo, d, m;
  if ((m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = t.match(/\b(\d{1,2})\s+(?:of\s+)?([a-z]{3,9})\.?,?\s+(\d{4})\b/))) [d, mo, y] = [+m[1], MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[3]];
  else if ((m = t.match(/\b([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/))) [mo, d, y] = [MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2], +m[3]];
  else if ((m = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/))) {
    const a = +m[1], b = +m[2]; y = +m[3];
    if (a > 12) [d, mo] = [a, b];
    else if (b > 12) [mo, d] = [a, b];
    else if (a === b) d = mo = a;
    else return '';            // 03/04/2027 could be March or April: leave it to the person
  } else return '';
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function heading(raw) {
  const line = strip(raw);
  const marked = /^\s*(?:#{1,6}\s|\*\*|__)/.test(raw);
  for (const [field, re] of HEADINGS) {
    const m = line.match(new RegExp(`^(?:${re.source})\\s*(?:[:–—]|\\s-\\s)\\s*(.*)$`, 'i'));
    if (m) return { field, rest: m[1].trim() };
    if (new RegExp(`^(?:${re.source})$`, 'i').test(line) && (marked || !['number', 'date', 'title'].includes(field))
      && (marked || !/^(events|summary)$/i.test(line))) return { field, rest: '' };
  }
  return null;
}

// Returns only the fields it found. Anything it cannot place goes into "happened", so no text is lost.
export function parseRecap(text) {
  const out = {}, loose = [];
  let current = null;
  const add = (f, v) => { if (v.trim()) out[f] = out[f] ? out[f] + '\n' + v : v; };
  for (const raw of (text || '').replace(/\r/g, '').split('\n')) {
    const clean = strip(raw);
    const inBody = current !== null;
    // "Session 5", "Session 5: The Old Mill", "Session 5 - 12 January 2027"
    const s = !inBody && out.number === undefined && clean.match(/^session\s*(?:number|no\.?|#)?\s*:?\s*#?(\d{1,3})\b\s*(?:recap)?\s*[:–—,.-]*\s*(.*)$/i);
    if (s) {
      out.number = +s[1];
      const rest = s[2].trim();
      if (rest) { const d = parseDate(rest); if (d && !out.date) out.date = d; else if (!out.title) out.title = rest; else loose.push(rest); }
      continue;
    }
    const h = heading(raw);
    if (h && !(inBody && ['number', 'date', 'title'].includes(h.field))) {
      if (h.field === 'number') {
        const n = h.rest.match(/\d{1,3}/);
        if (n) out.number = +n[0]; else if (h.rest) loose.push(clean);
      } else if (h.field === 'date') {
        const d = parseDate(h.rest);
        if (d) out.date = d; else if (h.rest) { out.unreadDate = h.rest; }
      } else if (h.field === 'title') out.title = h.rest;
      else { current = h.field; add(current, h.rest); }
      continue;
    }
    if (inBody) add(current, raw.replace(/\*\*|__/g, '').trimEnd());
    else if (clean) loose.push(clean);
  }
  if (loose.length) {
    if (!out.title && current !== null && loose.length === 1 && loose[0].length <= 80 && !/^[-*•]/.test(loose[0])) out.title = loose[0];
    else out.happened = [loose.join('\n'), out.happened].filter(Boolean).join('\n');
  }
  if (out.cliffhanger) out.cliffhanger = lines(out.cliffhanger).join(' ');
  if (out.dmNote) out.dmNote = out.dmNote.trim();
  return out;
}
