// 画面を動かすテスト用の、手元だけの保存先。
// Firestore と通信の部品のうち、イベント詳細・支払いの詳細が使う分だけを用意する。
// 文書は「パス → データ」の Map に置き、書き込みは writes に順番で残す。

export const io = { docs: new Map(), listeners: new Set(), writes: [], posts: [], uid: 'me', seq: 0, hold: null, holdRead: null, failOn: null, onDevice: null };

export function resetIo(docs = {}) {
  io.docs = new Map(Object.entries(docs).map(([path, data]) => [path, structuredClone(data)]));
  io.listeners.clear();
  io.writes = [];
  io.posts = [];
  io.uid = 'me';
  io.seq = 0;
  io.hold = null;
  io.holdRead = null;
  io.failOn = null;
  io.onDevice = null;
}

export const db = {};
export const functions = {};
export const onAuthStateChanged = (_auth, next) => { queueMicrotask(() => next(auth.currentUser)); return () => {}; };
export const auth = { get currentUser() { return io.uid ? { uid: io.uid } : null; }, onAuthStateChanged: (next) => onAuthStateChanged(auth, next) };

const join = (base, parts) => [base?.path, ...parts].filter(Boolean).join('/');
export const doc = (base, ...parts) => ({ path: join(base, parts), id: parts.at(-1) });
export const collection = (base, ...parts) => ({ path: join(base, parts), list: true });
export const where = (field, op, value) => ({ field, op, value });
export const orderBy = () => null;
export const limit = () => null;
export const query = (ref, ...filters) => ({ ...ref, filters: filters.filter(Boolean) });

const STAMP = { seconds: 0, toMillis: () => 0 };
export const serverTimestamp = () => ({ op: 'time' });
export const increment = (n) => ({ op: 'add', n });
export const arrayUnion = (...values) => ({ op: 'union', values });
export const arrayRemove = (...values) => ({ op: 'remove', values });
const settle = (before, value) => {
  if (value?.op === 'time') return STAMP;
  if (value?.op === 'add') return (Number(before) || 0) + value.n;
  if (value?.op === 'union') return [...new Set([...(before || []), ...value.values])];
  if (value?.op === 'remove') return (before || []).filter((v) => !value.values.includes(v));
  return value;
};
const merged = (before, patch) => {
  const next = { ...before };
  for (const [key, value] of Object.entries(patch)) next[key] = settle(before?.[key], value);
  return next;
};

const docSnap = (path) => {
  const data = io.docs.get(path);
  return { id: path.split('/').at(-1), ref: { path }, exists: () => data !== undefined, data: () => data, metadata: { fromCache: false } };
};
// 圏外で1件だけを読む。端末に残っていれば控えが、無ければ「無い」が、どちらも端末から届く
const onDeviceDoc = (path) => {
  const at = path.lastIndexOf('/');
  const cached = io.onDevice?.[path.slice(0, at)];
  if (!cached) return docSnap(path);
  const data = cached.includes(path.slice(at + 1)) ? io.docs.get(path) : undefined;
  return { ...docSnap(path), exists: () => data !== undefined, data: () => data, metadata: { fromCache: true } };
};
const matches = (value, { op, value: wanted }) => {
  if (op === 'array-contains') return (value || []).includes(wanted);
  if (op === 'in') return wanted.includes(value);
  if (op === '>=') return value >= wanted;
  if (op === '<=') return value <= wanted;
  return value === wanted;
};
const listSnap = (ref) => {
  const docs = [...io.docs.keys()]
    .filter((path) => path.startsWith(`${ref.path}/`) && !path.slice(ref.path.length + 1).includes('/'))
    .map(docSnap)
    .filter((snap) => (ref.filters || []).every((f) => matches(snap.data()[f.field], f)));
  const cached = io.onDevice?.[ref.path]; // 端末に残っていた分だけが先に届いた状態を作る
  const shown = cached ? docs.filter((snap) => cached.includes(snap.id)) : docs;
  return { docs: shown, empty: shown.length === 0, forEach: (fn) => shown.forEach(fn), docChanges: () => shown, metadata: { fromCache: !!cached } };
};
const snapOf = (ref) => (ref.list ? listSnap(ref) : onDeviceDoc(ref.path));

export const getDoc = async (ref) => {
  if (io.holdRead) await io.holdRead; // 読み込みの途中を作る
  const snap = onDeviceDoc(ref.path);
  if (snap.metadata.fromCache && !snap.exists()) throw Object.assign(new Error('client is offline'), { code: 'unavailable' });
  return snap;
};
export const getDocFromServer = getDoc;
export const getDocs = async (ref) => listSnap(ref);
export const deliver = () => { for (const listener of [...io.listeners]) listener(); };
export const onSnapshot = (ref, ...rest) => {
  const next = rest.find((arg) => typeof arg === 'function'); // 2番目に設定を渡す呼び方もある
  const listener = () => { if (io.listeners.has(listener)) next(snapOf(ref)); };
  io.listeners.add(listener);
  queueMicrotask(listener);
  return () => io.listeners.delete(listener);
};

const write = async (kind, path, data) => {
  if (io.hold) await io.hold; // 通信の途中を作る
  const refused = io.failOn?.(path); // true か、画面へ渡したいエラーそのもの
  if (refused) throw refused === true ? new Error('書き込めない') : refused;
  if (kind === 'update' && !io.docs.has(path)) throw new Error(`無い文書への更新: ${path}`);
  if (kind === 'delete') io.docs.delete(path);
  else io.docs.set(path, merged(kind === 'update' ? io.docs.get(path) : {}, data));
  io.writes.push({ kind, path, data });
  deliver();
};
export const setDoc = (ref, data) => write('set', ref.path, data);
export const updateDoc = (ref, data) => write('update', ref.path, data);
export const deleteDoc = (ref) => write('delete', ref.path);
export const addDoc = async (ref, data) => {
  const id = `new-${++io.seq}`;
  await write('add', `${ref.path}/${id}`, data);
  return { id };
};

// 通信をまとめた部品（チャット・お知らせ・サーバー側の処理）は、呼ばれたことだけを残す
const note = (name) => async (...args) => { io.posts.push([name, ...args]); };
export const ensurePaymentThread = note('ensurePaymentThread');
export const postPaymentEvent = note('postPaymentEvent');
export const postPaymentEventByTx = note('postPaymentEventByTx');
export const resolvePaymentThreadByTx = note('resolvePaymentThreadByTx');
export const retirePaymentThread = note('retirePaymentThread');
export const resolveThreadForTx = note('resolveThreadForTx');
export const publishPaymentAddedNotifications = note('publishPaymentAddedNotifications');
export const logApprovalBoth = note('logApprovalBoth');
export const subjectKey = () => '';
export const isSelfName = (name) => name === '自分';
export const threadIdFor = (...parts) => parts.join('_');
export const subjectLabel = () => '';
export const getMyName = async () => '自分';
export const getUserName = async () => '自分';
export const ensureThread = note('ensureThread');
export const subscribePendingInvites = () => () => {}; // 届いている招待は無いものとする
export const httpsCallable = () => async () => ({ data: {} });
export const COUNTER_REVERT_TEXT = '';
export const fetchBatchTransactions = async () => [];
export const decideSettlementApproval = async (input) => {
  if (io.hold) await io.hold;
  const refused = io.failOn?.('settlementBatch');
  if (refused) throw refused === true ? new Error('確定できない') : refused;
  io.posts.push(['decideSettlementApproval', input]);
  return {};
};
export const settlementErrorMessage = (error, fallback) => (error?.code ? error.message : fallback); // 本物と同じく、理由が付いていればそれを使う
export const makeRequestId = () => 'request';
