import { ref, computed, onUnmounted } from 'vue';
import { auth, db } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { buildGuideActions } from '../lib/guideActions.js';
import { unknownEmptyWatcher, combinedLoadState } from '../lib/failureReason.js';

// お支払いアシスタントの「次にやること」を、どのページからでも同じ内容で組み立てる。
// 自分の取引（受け取る=paidToId / 支払う=paidById）を購読し、優先度順のアクション配列を返す。
// state は 'loading' / 'failed' / 'ready'。読み込めていないのに「やることはありません」と出さないために使う。
export function useGuideActions() {
  const actions = ref([]);
  const recvList = ref([]);
  const payList = ref([]);
  const loadState = ref({ recv: 'loading', pay: 'loading' });
  const setLoadState = (key, value) => { loadState.value = { ...loadState.value, [key]: value }; };
  const state = computed(() => combinedLoadState(Object.values(loadState.value)));
  const nameCache = {};
  let unsubRecv = null;
  let unsubPay = null;
  let unsubAuth = null;

  async function nameOf(uid) {
    if (!uid) return '不明';
    if (nameCache[uid]) return nameCache[uid];
    try {
      const s = await getDoc(doc(db, 'users', uid));
      const n = s.exists() ? (s.data().name || '不明') : '不明';
      nameCache[uid] = n;
      return n;
    } catch {
      return '不明';
    }
  }

  function rebuild() {
    actions.value = buildGuideActions(recvList.value, payList.value);
  }

  // 受け取る側と支払う側は、自分と相手の欄が入れ替わるだけなので、同じ読み方をする
  function watchSide(myUid, mine, other, list, key) {
    const isUnknown = unknownEmptyWatcher();
    let latest = 0;
    const stop = onSnapshot(query(collection(db, 'transactions'), where(mine, '==', myUid)), { includeMetadataChanges: true }, async (snap) => {
      const turn = ++latest;
      const next = isUnknown(snap) ? 'failed' : 'ready';
      // 相手UIDが無い不正データ・完了済みは除外
      const docs = snap.docs.filter((d) => (d.data().status || 'unpaid') !== 'completed' && d.data()[other]);
      const rows = await Promise.all(docs.map(async (d) => {
        const data = d.data();
        // イベントのまとめて精算に予約ずみかどうかを判定できるよう、印をそのまま持たせる。
        return {
          id: d.id,
          name: await nameOf(data[other]),
          amount: data.amount,
          status: data.status || 'unpaid',
          eventSettlementPlanId: data.eventSettlementPlanId,
          settlementBatch: data.settlementBatch || null, // まとめ精算は1つの用事として、実際の額で出す
        };
      }));
      if (turn !== latest) return; // 名前を待つ間に新しい結果が届いたら、古いほうで上書きしない
      list.value = rows;
      rebuild();
      setLoadState(key, next);
    }, () => setLoadState(key, 'failed'));
    return () => { latest += 1; stop(); };
  }

  unsubAuth = onAuthStateChanged(auth, (user) => {
    if (unsubRecv) { unsubRecv(); unsubRecv = null; }
    if (unsubPay) { unsubPay(); unsubPay = null; }
    loadState.value = { recv: 'loading', pay: 'loading' };
    if (!user) {
      recvList.value = [];
      payList.value = [];
      actions.value = [];
      return;
    }
    const myUid = user.uid;

    unsubRecv = watchSide(myUid, 'paidToId', 'paidById', recvList, 'recv');
    unsubPay = watchSide(myUid, 'paidById', 'paidToId', payList, 'pay');
  });

  onUnmounted(() => {
    if (unsubRecv) unsubRecv();
    if (unsubPay) unsubPay();
    if (unsubAuth) unsubAuth();
  });

  return { actions, state };
}
