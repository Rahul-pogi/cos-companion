// Everything that talks to the database lives here.
import { initializeApp, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  connectFirestoreEmulator, collection, doc, onSnapshot, query, where, setDoc, getDocsFromServer } from './firebase.js';
import { firebaseConfig, emulator } from './config.js';

export const SHARED = ['meta', 'attendance', 'recaps', 'leads', 'people', 'characters'];
export const PRIVATE = ['journal', 'todos', 'theories', 'standouts'];
export const ALL = [...SHARED, ...PRIVATE];

export const data = Object.fromEntries([...ALL, 'sharedTheories'].map(c => [c, new Map()]));
const status = {};               // per collection: { ready, fromCache, pending }
let db, code, onChange = () => {}, onError = () => {}, privateStops = [];
export const configured = firebaseConfig.projectId !== 'PASTE-ME';

const safeGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage full or blocked */ } };

function listen(name, q) {
  const flag = `cos.synced.${code}.${name}`;
  status[name] = { ready: false, fromCache: true, pending: false };
  return onSnapshot(q, { includeMetadataChanges: true }, snap => {
    const { fromCache, hasPendingWrites } = snap.metadata;
    data[name] = new Map(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    // An empty answer from the phone's own copy only counts if we have synced before.
    if (!fromCache) safeSet(flag, '1');
    status[name] = { ready: status[name].ready || !fromCache || !snap.empty || !!safeGet(flag), fromCache, pending: hasPendingWrites };
    onChange();
  }, err => onError(err));
}

const col = name => collection(db, 'campaigns', code, name);

export function start(campaignCode, changed, failed) {
  code = campaignCode; onChange = changed; onError = failed;
  db = initializeFirestore(initializeApp(firebaseConfig), {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
  if (emulator) connectFirestoreEmulator(db, emulator.host, emulator.port);
  SHARED.forEach(c => listen(c, col(c)));
  listen('sharedTheories', query(col('theories'), where('shared', '==', true)));
}

// Only ever asks for the private notes of the person using this phone.
export function watchPrivate(owner) {
  privateStops.forEach(stop => stop());
  PRIVATE.forEach(c => { data[c] = new Map(); delete status[c]; });
  privateStops = owner ? PRIVATE.map(c => listen(c, query(col(c), where('owner', '==', owner)))) : [];
}

export const ready = () => [...SHARED, 'sharedTheories'].every(c => status[c]?.ready);
export const privateReady = c => !!status[c]?.ready;
export const connected = () => navigator.onLine && Object.values(status).some(s => !s.fromCache);
export const pending = () => Object.values(status).some(s => s.pending);

export const newId = () => doc(col('meta')).id;

// Writes land on the phone at once; the promise settles when the database confirms.
export const put = (name, id, fields) => setDoc(doc(db, 'campaigns', code, name, id), fields, { merge: true });

export async function fetchAll() {
  const job = Promise.all(ALL.map(async c => [c, (await getDocsFromServer(col(c))).docs.map(d => ({ id: d.id, ...d.data() }))]));
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 20000));
  return Object.fromEntries(await Promise.race([job, timeout]));
}
