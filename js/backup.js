// The "Export everything" file: a readable part for people, then a data part the app can restore from.
import { lines } from './parse.js';
const START = '----- BACKUP DATA BELOW: DO NOT EDIT -----', END = '----- END OF BACKUP DATA -----';

const toB64 = s => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); };
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
const bullets = s => lines(s).map(l => `- ${l}`).join('\n');
const by = (k, dir = 1) => (a, b) => ((a[k] ?? 0) > (b[k] ?? 0) ? 1 : (a[k] ?? 0) < (b[k] ?? 0) ? -1 : 0) * dir;

export function makeBackup(all, me, meName, when = new Date()) {
  const out = [], p = (...x) => out.push(...x, '');
  const meta = Object.fromEntries(all.meta.map(m => [m.id, m]));
  const tag = x => x.archived ? ' (archived)' : '';
  const credit = x => `Added by ${x.createdBy || 'unknown'}${x.createdAt ? ' on ' + new Date(x.createdAt).toISOString().slice(0, 10) : ''}; last edited by ${x.updatedBy || 'unknown'}`;
  const section = (t, list, fn) => { p(`## ${t}`); if (!list.length) p('Nothing here yet.'); list.forEach(fn); };
  p('# COS Companion: full export', `Saved ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC by ${meName}.`,
    'The first part is for reading. It holds everything shared, plus the private notes of the person who saved it. Everyone else\'s private notes are in the backup block at the end, in coded form, so nothing is lost and nobody reads them by accident.');
  const s = meta.session || {};
  p('## Next session', `Session ${s.number || 1}`, `Date: ${s.date || 'not set'}  `, `Time: ${s.time || 'not set'}  `, `Backup day: ${s.backup || 'not set'}`);
  const names = Object.fromEntries(all.characters.map(c => [c.id, c.name]));
  section('Attendance', [...all.attendance].sort(by('number')), a => out.push(`- Session ${a.number}${a.date ? ` (${a.date})` : ''}: ${names[a.who] || a.updatedBy || 'Unknown'}, ${a.answer}`)); out.push('');
  section('Recaps', [...all.recaps].sort(by('number')), r => {
    p(`### Session ${r.number}${r.title ? ': ' + r.title : ''}${tag(r)}`); if (r.date) p(r.date);
    for (const [k, t] of [['happened', 'What happened'], ['leads', 'New leads'], ['people', 'New people met']]) if (r[k]) p(`**${t}**`, '', bullets(r[k]));
    if (r.cliffhanger) p(`**Cliffhanger:** ${r.cliffhanger}`); if (r.dmNote) p(`**DM's note:** ${r.dmNote}`); p(credit(r));
  });
  section('Leads', [...all.leads].sort(by('createdAt')), l => p(`### ${l.text}${tag(l)}`, `${l.kind}, ${l.status}`, ...(l.details ? [l.details] : []), credit(l)));
  section('People', [...all.people].sort(by('name')), n => p(`### ${n.name}${tag(n)}`, `Status: ${n.status}`, ...(n.where ? [`Where we met: ${n.where}`] : []), ...(n.notes ? [`What we think: ${n.notes}`] : []), ...(n.image ? [`Image: ${n.image}`] : []), credit(n)));
  section('Party', [...all.characters].sort(by('createdAt')), c => p(`### ${c.name}`, `Played by ${c.player || 'unknown'}. ${c.cls || ''} (${c.status})`, ...(c.about ? [c.about] : []), ...(c.epitaph ? [`Epitaph: ${c.epitaph}`] : []), ...(c.image ? [`Image: ${c.image}`] : [])));
  section('Shared theories', all.theories.filter(t => t.shared && !t.archived), t => p(t.text, `Theory by ${t.createdBy}`));
  const saf = meta.safety || {};
  p('## Safety', '**Lines (never in the game)**', '', bullets(saf.lines) || 'None listed.'); p('**Veils (happens off-screen)**', '', bullets(saf.veils) || 'None listed.');
  const mine = k => all[k].filter(x => x.owner === me);
  p(`# Private notes of ${meName}`);
  section('Journal', mine('journal').sort(by('createdAt')), j => p(`### ${j.title || 'Untitled'}${tag(j)}`, j.text || ''));
  section('To-do', mine('todos').sort(by('createdAt')), t => out.push(`- [${t.done ? 'x' : ' '}] ${t.text}${tag(t)}`)); out.push('');
  section('Theories', mine('theories').sort(by('createdAt')), t => p(`- ${t.text}${t.shared ? ' (shared with party)' : ''}${tag(t)}`));
  section('What stood out', mine('standouts').sort(by('number')), t => p(`### Session ${t.number}${tag(t)}`, t.text || ''));
  return out.join('\n') + `\n${START}\n${toB64(JSON.stringify({ app: 'cos-companion', version: 1, saved: when.toISOString(), data: all }))}\n${END}\n`;
}

export function readBackup(text) {
  const a = text.indexOf(START), b = text.lastIndexOf(END);
  if (a < 0 || b < a) throw new Error('no data');
  const parsed = JSON.parse(fromB64(text.slice(a + START.length, b).replace(/\s/g, '')));
  if (parsed.app !== 'cos-companion' || !parsed.data) throw new Error('wrong file');
  return parsed;
}
