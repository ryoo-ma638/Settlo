<template>
  <div class="pend">
    <PageHeader title="承認待ち" fallback="/" />

    <main class="pend__body">
      <!-- 催促されている支払い（強調・一番上） -->
      <section v-if="reminded.length" class="pend__sec">
        <h2 class="pend__title pend__title--alert">催促されています</h2>
        <button v-for="t in reminded" :key="t.id" class="prow prow--alert" @click="openTx(t)">
          <span class="prow__badge prow__badge--remind">催促{{ t.remindCount }}回</span>
          <span class="prow__main">
            <span class="prow__name">{{ t.opponentName }}さんへの支払い</span>
            <span class="prow__sub">{{ t.label }}</span>
          </span>
          <span class="prow__amt tnum">¥{{ (t.amount || 0).toLocaleString() }}</span>
        </button>
      </section>

      <!-- あなたの承認待ち（相手が「支払った」と申請中・あなたが承認する） -->
      <section class="pend__sec">
        <h2 class="pend__title">あなたが承認</h2>
        <div v-if="toApprove.length === 0" class="pend__empty">{{ emptyText('approve', 'あなたが承認するものはありません') }}</div>
        <button v-for="t in toApprove" :key="t.id" class="prow" @click="openTx(t)">
          <span class="prow__badge prow__badge--wait">承認待ち</span>
          <span class="prow__main">
            <span class="prow__name">{{ t.opponentName }}さんの支払い</span>
            <span class="prow__sub">{{ t.label }}</span>
            <span v-if="t.note" class="prow__note">{{ t.note }}</span>
          </span>
          <span class="prow__amt tnum">¥{{ (t.amount || 0).toLocaleString() }}</span>
        </button>
      </section>

      <!-- 相手の承認待ち（あなたが「支払った」と申請済み・相手の承認待ち） -->
      <section class="pend__sec">
        <h2 class="pend__title">相手の承認待ち</h2>
        <div v-if="waitingOther.length === 0" class="pend__empty">{{ emptyText('waiting', '相手の承認待ちはありません') }}</div>
        <button v-for="t in waitingOther" :key="t.id" class="prow" @click="openTx(t)">
          <span class="prow__badge prow__badge--sent">申請中</span>
          <span class="prow__main">
            <span class="prow__name">{{ t.opponentName }}さんへの支払い</span>
            <span class="prow__sub">{{ t.label }}</span>
            <span v-if="t.note" class="prow__note">{{ t.note }}</span>
          </span>
          <span class="prow__amt tnum">¥{{ (t.amount || 0).toLocaleString() }}</span>
        </button>
      </section>

      <!-- 承認・拒否の履歴（消えずに残る） -->
      <section class="pend__sec">
        <h2 class="pend__title">承認・拒否の履歴</h2>
        <div v-if="history.length === 0" class="pend__empty">{{ emptyText('history', 'まだ履歴はありません') }}</div>
        <div v-for="h in history" :key="h.id" class="hrow">
          <span class="hrow__badge" :class="h.outcome === 'approved' ? 'is-ok' : 'is-ng'">{{ h.outcome === 'approved' ? '承認' : '拒否' }}</span>
          <span class="hrow__text">{{ historyText(h) }}</span>
          <span class="hrow__time">{{ fmtTime(h.createdAt) }}</span>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { db, auth } from '@/firebase';
import { collection, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';
import PageHeader from '../components/PageHeader.vue';
import { formatDate, batchBreakdownText, hasOffset } from '../lib/format';
import { unknownEmptyWatcher } from '../lib/failureReason';

const router = useRouter();
const myUid = auth.currentUser?.uid || '';
const toApprove = ref([]);   // 自分が承認する
const waitingOther = ref([]); // 相手の承認待ち
const reminded = ref([]);     // 自分が催促されている（早く払ってと促されている）
const history = ref([]);
const unsubs = [];
// 'loading' / 'failed' / 'ready'。読み込めていないのに「ありません」と出さない
const state = ref({ approve: 'loading', waiting: 'loading', history: 'loading' });
const setState = (key, value) => { state.value = { ...state.value, [key]: value }; };
const isUnknown = { approve: unknownEmptyWatcher(), waiting: unknownEmptyWatcher(), history: unknownEmptyWatcher() };
const emptyText = (key, none) => ({ loading: '読み込み中…', failed: '読み込めていません。通信できているか確かめて、画面を開き直してください。' }[state.value[key]] || none);
const failedOn = (key) => (error) => { console.error('承認待ちを読み込めませんでした:', error); setState(key, 'failed'); };

const nameCache = {};
const resolveName = async (uid) => {
  if (!uid) return '相手';
  if (nameCache[uid]) return nameCache[uid];
  try { const u = await getDoc(doc(db, 'users', uid)); if (u.exists()) { nameCache[uid] = u.data().name || '相手'; return nameCache[uid]; } } catch (e) {}
  return '相手';
};
const labelOf = (t) => {
  const ev = t.eventName && t.eventName !== t.itemName ? `${t.eventName}・` : '';
  return `${ev}${t.itemName || '取引'}`;
};

// 🌟 まとめ精算（双方向・相殺あり）は1件ずつ並べると、お知らせの「実質¥100」と
//    一覧の「¥500」が食い違って見える。同じ精算は1行にまとめ、実質の金額＋内訳を出す。
const groupByBatch = (list) => {
  const out = [];
  const seen = new Map();
  for (const t of list) {
    const b = t.settlementBatch;
    if (!b || !b.id || (b.role || 'main') !== 'main' || !hasOffset(b)) { out.push(t); continue; }
    if (seen.has(b.id)) continue; // 同じ精算の2件目以降は1行目にまとまっている
    const row = {
      ...t,
      batchId: b.id,
      amount: Number(b.net) || 0,        // 実際にやり取りする金額（お知らせと同じ数字）
      label: `まとめ精算・対象${b.count || 1}件`,
      note: batchBreakdownText(b, myUid),
    };
    seen.set(b.id, row);
    out.push(row);
  }
  return out;
};

const buildList = async (docs, opponentField) => {
  const out = [];
  for (const d of docs) {
    const data = d.data();
    if (data.status !== 'awaiting_approval') continue;
    if (!data[opponentField]) continue; // 相手UIDが無い不正データは出さない
    out.push({ id: d.id, ...data, label: labelOf(data), opponentName: await resolveName(data[opponentField]) });
  }
  return out.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
};

const fmtTime = (ts) => formatDate(ts);
const historyText = (h) => {
  const kindLabel = h.kind === 'friend' ? 'フレンド申請' : (h.kind === 'settlement' ? '未精算戻し' : '支払い');
  const amt = h.amount ? `（¥${Number(h.amount).toLocaleString()}）` : '';
  const item = h.itemName ? `「${h.itemName}」` : '';
  if (h.role === 'byMe') return `${h.otherName}さんの${kindLabel}${item}${amt}を${h.outcome === 'approved' ? '承認' : '拒否'}しました`;
  return `${h.otherName}さんがあなたの${kindLabel}${item}${amt}を${h.outcome === 'approved' ? '承認' : '拒否'}しました`;
};

const openTx = (t) => {
  const prefix = t.paidToId === myUid ? 'waiting' : 'unpaid';
  // まとめ精算の行は、対象すべてと内訳が見られるまとめ詳細へ
  if (t.batchId) { router.push(`/payment-detail/${prefix}-batch-${t.batchId}`); return; }
  router.push(`/payment-detail/${prefix}-${t.id}`);
};

onMounted(() => {
  if (!myUid) return;
  // 自分が受け取る側＝自分が承認する
  unsubs.push(onSnapshot(query(collection(db, 'transactions'), where('paidToId', '==', myUid)), { includeMetadataChanges: true }, async (snap) => {
    const unknown = isUnknown.approve(snap);
    toApprove.value = groupByBatch(await buildList(snap.docs, 'paidById'));
    setState('approve', unknown ? 'failed' : 'ready');
  }, failedOn('approve')));
  // 自分が支払う側＝「相手の承認待ち」と「催促されている（未払いで催促あり）」の両方を作る
  unsubs.push(onSnapshot(query(collection(db, 'transactions'), where('paidById', '==', myUid)), { includeMetadataChanges: true }, async (snap) => {
    const unknown = isUnknown.waiting(snap);
    const waiting = [], rem = [];
    for (const d of snap.docs) {
      const data = d.data();
      if (data.status === 'completed') continue;
      if (!data.paidToId) continue; // 相手UIDが無い不正データは出さない
      const base = { id: d.id, ...data, label: labelOf(data), opponentName: await resolveName(data.paidToId) };
      if (data.status === 'awaiting_approval') waiting.push(base);
      if ((data.remindCount || 0) > 0 && data.status === 'unpaid') rem.push(base);
    }
    waitingOther.value = groupByBatch(waiting.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
    reminded.value = rem.sort((a, b) => (b.lastRemindedAt?.seconds || 0) - (a.lastRemindedAt?.seconds || 0));
    setState('waiting', unknown ? 'failed' : 'ready');
  }, failedOn('waiting')));
  // 承認・拒否の履歴
  unsubs.push(onSnapshot(query(collection(db, 'approvalHistory'), where('userId', '==', myUid)), { includeMetadataChanges: true }, (snap) => {
    history.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    setState('history', isUnknown.history(snap) ? 'failed' : 'ready');
  }, failedOn('history')));
});
onUnmounted(() => { unsubs.forEach((u) => u && u()); });
</script>

<style scoped>
.pend__body { padding: 8px 0 28px; }
.pend__sec { margin-bottom: 18px; }
.pend__title { font-size: 13px; font-weight: var(--fw-bold); color: var(--c-text-sub); margin: 0 0 6px; padding: 0 var(--pad); }
.pend__empty { font-size: 13px; color: var(--c-text-faint); font-weight: var(--fw-medium); padding: 12px var(--pad); }

.prow {
  width: 100%; display: flex; align-items: center; gap: 10px;
  padding: 13px var(--pad); background: var(--c-surface); border: none;
  border-bottom: 1px solid var(--c-line); text-align: left; cursor: pointer;
}
.prow:active { background: var(--c-surface-2); }
.prow__badge { flex-shrink: 0; font-size: 10px; font-weight: var(--fw-black); padding: 3px 8px; border-radius: 999px; }
.prow__badge--wait { background: var(--c-pay-weak, #fffbeb); color: var(--c-pay-strong); }
.prow__badge--sent { background: var(--c-brand-weak); color: var(--c-brand); }
.prow__badge--remind { background: var(--c-danger); color: #fff; }
.pend__title--alert { color: var(--c-danger); }
.prow--alert { background: var(--c-danger-weak); border-left: 4px solid var(--c-danger); }
.prow--alert:active { background: #fde8e8; }
.prow__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.prow__name { font-size: 14px; font-weight: var(--fw-bold); color: var(--c-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prow__sub { font-size: 12px; color: var(--c-text-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prow__note { font-size: 11.5px; line-height: 1.5; color: var(--c-text-sub); font-weight: var(--fw-medium); white-space: normal; }
.prow__amt { flex-shrink: 0; font-size: 15px; font-weight: var(--fw-black); color: var(--c-ink); }

.hrow { display: flex; align-items: center; gap: 10px; padding: 11px var(--pad); border-bottom: 1px solid var(--c-line); }
.hrow__badge { flex-shrink: 0; font-size: 10px; font-weight: var(--fw-black); padding: 3px 8px; border-radius: 999px; }
.hrow__badge.is-ok { background: var(--c-brand-weak); color: var(--c-brand); }
.hrow__badge.is-ng { background: var(--c-danger-weak); color: var(--c-danger); }
.hrow__text { flex: 1; min-width: 0; font-size: 13px; color: var(--c-text); font-weight: var(--fw-medium); }
.hrow__time { flex-shrink: 0; font-size: 11px; color: var(--c-text-faint); }
</style>
