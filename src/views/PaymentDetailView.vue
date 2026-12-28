<template>
  <div class="payment-detail-container">
    <PageHeader :title="pageTitle" />

    <main class="content">
      <div v-if="loading" class="state-msg">情報を取得中…</div>

      <div v-else-if="reservedSettlement" class="reserved-box">
        <h2>イベントでまとめて精算しています</h2>
        <p>この元の支払いは個別には操作できません。組み替え後の金額と現在の状況をイベントで確認してください。</p>
        <button class="method-btn reserved-box__button" @click="openReservedSettlement">まとめて精算を確認する</button>
      </div>

      <template v-else-if="items.length > 0">
        <div class="summary-card" :class="modeClass">
          <p class="summary-label">{{ modeLabel }}</p>
          <h2 class="total-amount">¥{{ headlineAmount.toLocaleString() }}</h2>
          <p v-if="isBatch" class="count-badge">内訳: {{ items.length }}件</p>
          <p v-if="remindCount > 0" class="remind-status">催促 {{ remindCount }}回 送信済み<template v-if="lastRemindedText">・最終 {{ lastRemindedText }}</template></p>
        </div>

        <!-- まとめ精算（双方向）の内訳。お知らせ・承認待ち一覧と同じ数字を出して、
             「¥100と¥500のどちらが本当か分からない」を無くす。 -->
        <div v-if="breakdownText" class="offset-note">
          <p class="offset-note__title">まとめ精算・相殺の内訳</p>
          <p class="offset-note__text">{{ breakdownText }}</p>
          <p v-if="isSettleBatch" class="offset-note__sub">下の一覧は、この精算の対象になった支払い（合計 ¥{{ totalAmount.toLocaleString() }}）です。</p>
          <template v-else>
            <p class="offset-note__sub">
              この支払い ¥{{ totalAmount.toLocaleString() }} は、そのまとめ精算の{{ isOffsetItem ? '相殺に使われました' : '対象です' }}。
            </p>
            <button v-if="settlementBatch?.id" class="offset-note__link" @click="openBatchDetail">まとめ精算の詳細を見る ›</button>
          </template>
        </div>

        <!-- イベントの精算サマリーは相殺後の金額を出す。この画面は片方向の額面なので、
             逆向きの未決済が残っているときは差の理由と相殺の入口を添える。 -->
        <div v-if="isEventBatch && counterOpenTotal > 0" class="offset-note">
          <p class="offset-note__title">相殺できる分が残っています</p>
          <p class="offset-note__text">
            この画面の ¥{{ totalAmount.toLocaleString() }} は{{ mode === 'remind' ? '受け取る' : '支払う' }}分だけの合計です。
            {{ opponentName }}さんとは逆向きに ¥{{ counterOpenTotal.toLocaleString() }} が残っているため、
            差し引きは ¥{{ Math.abs(totalAmount - counterOpenTotal).toLocaleString() }} になります。
          </p>
          <p class="offset-note__sub">相殺してまとめて精算するときは、支払い画面の「まとめて」から手続きできます。</p>
        </div>

        <PaymentReceipt v-if="!isBatch" :item="items[0]" />
        <BatchItemList v-else :items="items" @select="openOverlay" />

        <template v-if="!isCompleted">
          <!-- 🌟 承認待ちの状態を「誰待ちか」はっきり表示 -->
          <div v-if="isAwaitingApproval" class="await-banner" :class="{ 'await-banner--action': mode === 'remind' }">
            <span class="await-banner__icon">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            </span>
            <div class="await-banner__body">
              <template v-if="mode === 'remind'">
                <p class="await-banner__title">{{ opponentName }}さんが「支払い済み」にしました</p>
                <p v-if="approveInBatch" class="await-banner__text">この支払いは、相手ごとの精算の1件です。承認は、対象の支払いをまとめて行います。</p>
                <p v-else class="await-banner__text">内容を確認し、下の「承認して完了にする」を押すと精算が完了します。</p>
              </template>
              <template v-else>
                <p class="await-banner__title">{{ opponentName }}さんの承認待ちです</p>
                <p class="await-banner__text">承認リクエストを送信済みです。相手が承認すると精算が完了します。</p>
              </template>
            </div>
          </div>

          <section v-if="!isAwaitingApproval" class="action-section">
            <h3 class="section-sub">{{ mode === 'remind' ? '相手に請求する' : 'アプリで決済' }}</h3>
            <PayPayAction :mode="mode" :opponentUid="targetUid" />
            <button v-if="mode === 'remind'" class="method-btn remind-btn" data-tour="pd-remind" :disabled="submitting" @click="openRemind">
              支払いを催促する{{ alreadyReminded ? `（送信済み ${remindCount}回）` : '（通知を送る）' }}
            </button>
          </section>

          <footer class="footer-actions">
            <h3 v-if="!isAwaitingApproval" class="section-sub">{{ mode === 'remind' ? '受け取ったことを記録する' : '払ったことを伝える' }}</h3>

            <!-- まとめ精算の1件：承認は全件まとめてなので、合計と内訳が見える画面で行う -->
            <button v-if="approveInBatch" class="method-btn approve" @click="openBatchDetail">
              精算の内訳を見て承認する
            </button>

            <!-- 受け取る側：承認待ち → 承認 or 拒否 -->
            <template v-else-if="mode === 'remind' && isAwaitingApproval">
              <button class="method-btn approve" :disabled="submitting" @click="approvePayment">
                承認して完了にする
              </button>
              <button class="method-btn reject" :disabled="submitting" @click="rejectPayment">
                リクエストを拒否する
              </button>
            </template>

            <!-- 支払う側：承認待ち → 押せない（二重送信防止） -->
            <button v-else-if="mode === 'pay' && isAwaitingApproval" class="method-btn disabled-btn" disabled>
              {{ opponentName }}さんの承認待ち
            </button>

            <button v-else class="method-btn cash" :disabled="submitting" @click="confirmCash">
              {{ mode === 'remind' ? '受け取った (完了にする)' : '支払った (承認リクエスト)' }}
            </button>
          </footer>

          <!-- 相談からこの画面へは来られるのに、この画面から相談へは行けなかった -->
          <section v-if="canConsult" class="consult-section">
            <button class="method-btn consult-btn" @click="openConsult">
              この支払いについて相談する
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-11.9 7.6L3 21l1.9-6.1A8.4 8.4 0 1 1 21 11.5z"/></svg>
            </button>
            <p class="consult-note">{{ opponentName }}さんと、この1件についてだけやり取りできます。</p>
          </section>
        </template>
        
        <section v-else class="completed-section">
          <div class="completed-card">
            <span class="completed-icon"><svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#059669" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></span>
            <h3 class="completed-title">この取引は完了しています</h3>
            <p class="completed-date">すべての精算が終了しました。</p>
          </div>
        </section>
      </template>

      <!-- 読み込めなかったときに「済んだ」と読める文を出すと、払い忘れにつながる。失敗と対象なしは分ける -->
      <div v-else-if="loadFailed" class="empty-box" role="alert">
        <p class="empty-box__title">支払いを読み込めませんでした</p>
        <p class="empty-box__desc">精算が済んだかどうかは、まだ分かりません。通信できているか確かめて、画面を開き直してください。</p>
      </div>
      <div v-else class="empty-box">
        <p class="empty-box__title">この支払いは表示できません</p>
        <p class="empty-box__desc">精算が済んだか、取り消された可能性があります。支払いの一覧で確かめてください。</p>
      </div>
    </main>

    <Teleport to="body">
      <div v-if="selectedItem" class="overlay" @click.self="selectedItem = null">
        <div class="overlay-content">
          <button class="close-overlay" @click="selectedItem = null" aria-label="閉じる">×</button>
          <PaymentReceipt :item="selectedItem" />
          <button class="main-btn" @click="selectedItem = null">閉じる</button>
        </div>
      </div>

      <BaseModal
        :show="modalState.show"
        :type="modalState.type"
        :title="modalState.title"
        :message="modalState.message"
        :showCancel="modalState.showCancel"
        :confirmText="modalState.confirmText"
        :cancelText="modalState.cancelText"
        :withReason="modalState.withReason"
        :reasonPlaceholder="modalState.reasonPlaceholder"
        @confirm="handleConfirmModal"
        @cancel="modalState.show = false"
        @close="modalState.show = false"
      />

      <RemindModal :isOpen="remindModalOpen" @close="remindModalOpen = false" @send="sendReminder" />
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, reactive } from 'vue';
import { useRoute, useRouter } from 'vue-router'; 
import { db, auth } from '@/firebase'; 
import { doc, getDoc, updateDoc, collection, addDoc, serverTimestamp, query, where, getDocs, increment } from 'firebase/firestore';
import PaymentReceipt from '../components/PaymentReceipt.vue';
import BatchItemList from '../components/BatchItemList.vue';
import PayPayAction from '../components/PayPayAction.vue';
import BaseModal from '../components/BaseModal.vue';
import RemindModal from '../components/RemindModal.vue';
import PageHeader from '../components/PageHeader.vue';
import { resolveThreadForTx, postPaymentEventByTx, resolvePaymentThreadByTx, threadIdFor, subjectLabel } from '@/lib/thread';
import { getMyName } from '@/lib/userName';
import { formatDate, batchBreakdownText, hasOffset } from '@/lib/format';
import { isMultiBatch } from '@/lib/guideActions';
import { COUNTER_REVERT_TEXT, fetchBatchTransactions } from '@/lib/settlement';
import { decideSettlementApproval, settlementErrorMessage, makeRequestId } from '@/lib/settlementApi';
import { settlementFollowUps } from '@/lib/settlementEffects';
import { UNPAID_PATCH, REJECTED_PATCH, COMPLETED_PATCH, AWAITING_PATCH } from '@/lib/transactionPatch';
import { normalizeStatus, OPEN } from '@/lib/eventStatus';
import { showLateFailure } from '@/lib/toast';
import { failureReason, serverReason } from '@/lib/failureReason';
import { assertStandardPaymentAllowed, eventSettlementRouteOf, isEventSettlementReserved } from '@/lib/eventSettlementGuard';

const route = useRoute();
const router = useRouter(); 
// この画面が受け持つ支払い（unpaid-… は自分が払う側、waiting-… は受け取る側）。開いたときに1回だけ決める。
// あとから URL を見直すと、読み込んだ支払いと「払う・受け取る」の向きが食い違う。
const pageId = String(route.params.id || '');
const selectedItem = ref(null);
const items = ref([]); 
const loading = ref(true);
const loadFailed = ref(false); // 読み込みの失敗と「対象が無い」を分けて出す
const targetUid = ref(''); 
const reservedSettlement = ref(null);

const openReservedSettlement = () => {
  const target = eventSettlementRouteOf(reservedSettlement.value || {});
  if (target) router.replace(target);
};

// 🌟 取引のステータスをデータベースから取得して保持する変数
const currentStatus = ref('unpaid');
// 二重送信を防ぐためのフラグ（リクエスト連打→エラー対策）
const submitting = ref(false);
// 催促モーダルの開閉
const remindModalOpen = ref(false);

// 🌟 URLパラメータではなく、実際のデータベースのステータスを見て判断する！
const isCompleted = computed(() => currentStatus.value === 'completed');
const isAwaitingApproval = computed(() => currentStatus.value === 'awaiting_approval');

const modalState = reactive({
  show: false, type: 'info', title: '', message: '',
  showCancel: false, confirmText: 'OK', cancelText: 'キャンセル', onConfirm: null,
  withReason: false, reasonPlaceholder: ''
});
let left = false; // この画面を離れたか
onUnmounted(() => { left = true; });
const showModal = (options) => {
  if (left) {
    if (options.type === 'error') showLateFailure(items.value[0]?.itemName || '支払い', options.title, options.message);
    return;
  }
  Object.assign(modalState, { showCancel: false, confirmText: 'OK', cancelText: 'キャンセル', onConfirm: null, withReason: false, reasonPlaceholder: '', ...options, show: true });
};
const handleConfirmModal = (reason) => {
  if (modalState.onConfirm) modalState.onConfirm(reason);
  modalState.show = false;
};

const mode = computed(() => (pageId.includes('waiting') ? 'remind' : 'pay'));

const isBatch = computed(() => pageId.includes('batch') || pageId === 'all' || pageId.includes('event'));
const modeLabel = computed(() => {
  if (isSettleBatch.value && breakdownText.value) return mode.value === 'remind' ? '実際に受け取る金額' : '実際に支払う金額';
  return mode.value === 'remind' ? 'ご請求合計' : 'お支払い合計';
});
const modeClass = computed(() => mode.value === 'remind' ? 'blue-mode' : 'orange-mode');
const totalAmount = computed(() => items.value.reduce((sum, i) => sum + (i.amount || 0), 0));

// 🌟 まとめ精算（双方向）の内訳。表示の大きい金額は「実際にやり取りする額（相殺後）」に揃える。
const settlementBatch = ref(null);
const breakdownText = computed(() => batchBreakdownText(settlementBatch.value, auth.currentUser?.uid));
const headlineAmount = computed(() =>
  isSettleBatch.value && hasOffset(settlementBatch.value) ? Number(settlementBatch.value.net) || 0 : totalAmount.value
);
// この1件が「相殺に使われた側」か（対象そのものではない）
const isOffsetItem = computed(() => (settlementBatch.value?.role || 'main') === 'offset');
const opponentName = computed(() => items.value[0]?.name || '相手');

// 🌟 この取引についての相談（会話）へ。
//    会話は「2人＋取引1件」で決まるので、まとめて精算のように複数件を束ねた画面では出さない
//    （どの取引の会話か決められず、相手と別のスレッドを開いてしまうため）。
const canConsult = computed(() =>
  !isBatch.value && !isSettleBatch.value && items.value.length === 1 &&
  !!(items.value[0]?.opponentUid || targetUid.value)
);
const openConsult = () => {
  const it = items.value[0];
  const myUid = auth.currentUser?.uid;
  const otherUid = it?.opponentUid || targetUid.value;
  if (!myUid || !otherUid || !it) return;
  // 件名は通知から開いたときと同じ作り方にする。ここだけ別の文言にすると、
  // 相手の一覧に出る件名を上書きしてしまう。
  const label = subjectLabel({ type: 'payment_reminder', eventName: it.eventName, itemName: it.itemName, amount: it.amount });
  router.push({
    name: 'Thread',
    params: { id: threadIdFor(myUid, otherUid, `t-${it.id}`) },
    query: { label, other: otherUid, otherName: it.name || '相手', eventId: it.eventId || '', tx: it.id },
  });
};
// 催促の送信回数（再送の確認や表示に使う）
const remindCount = computed(() => Math.max(0, ...items.value.map(i => i.remindCount || 0), 0));
const alreadyReminded = computed(() => remindCount.value > 0);
// 催促の最終送信日（立替履歴からの詳細でも催促状況が分かるように）
const lastRemindedText = computed(() => {
  let latest = 0;
  for (const it of items.value) { const s = it.lastRemindedAt?.seconds || 0; if (s > latest) latest = s; }
  if (!latest) return '';
  const d = new Date(latest * 1000);
  return `${d.getMonth() + 1}/${d.getDate()}`;
});

const pageTitle = computed(() => {
  if (isSettleBatch.value) return 'まとめ精算の詳細';
  if (mode.value === 'remind') {
    return pageId.includes('event') ? 'イベントのまとめて受け取り' : (isBatch.value ? 'まとめて催促' : '催促の詳細');
  } else {
    return pageId.includes('event') ? 'イベントのまとめてお支払い' : (isBatch.value ? 'まとめてお支払い' : 'お支払いの詳細');
  }
});

const transactionId = computed(() => pageId.replace('waiting-', '').replace('unpaid-', ''));

// 🌟 まとめ精算（相殺つき）の詳細 … /payment-detail/waiting-batch-<batchId>
const isSettleBatch = computed(() => pageId.includes('batch-'));
// 1件だけの画面から承認すると、画面の金額とまとめた金額が違うためサーバーに止められる
const approveInBatch = computed(() => mode.value === 'remind' && isAwaitingApproval.value
  && !isBatch.value && !isSettleBatch.value && isMultiBatch(settlementBatch.value));
const settleBatchId = computed(() =>
  pageId.replace('waiting-', '').replace('unpaid-', '').replace('batch-', '')
);
// まとめ詳細は「対象（main）の側」から見る画面。自分が払う側なら unpaid-、受け取る側なら waiting-。
const openBatchDetail = () => {
  const b = settlementBatch.value;
  if (!b || !b.id) return;
  const prefix = b.payerUid === auth.currentUser?.uid ? 'unpaid' : 'waiting';
  router.push(`/payment-detail/${prefix}-batch-${b.id}`);
};

// 🌟 「まとめて（イベント単位）」かどうかと、その eventId
// 同じ相手との逆向きの未決済（相殺できる分）の合計。イベントの精算サマリーは
// 相殺後の金額を出すので、この画面の額面との差をここで説明する。
const counterOpenTotal = ref(0);
const isEventBatch = computed(() => pageId.includes('event-'));
const eventBatchId = computed(() =>
  pageId.replace('event-', '').replace('waiting-', '').replace('unpaid-', '')
);

onMounted(async () => {
  const myUid = auth.currentUser?.uid;
  try {
    if (isSettleBatch.value) {
      // 🌟 まとめ精算：同じ精算（batchId）の対象取引をまとめて表示する。
      //    大きい金額＝実際にやり取りする額、一覧＝対象になった支払い、で数字の食い違いを無くす。
      const side = mode.value === 'remind' ? 'receive' : 'pay';
      const txs = await fetchBatchTransactions(myUid, settleBatchId.value, side);
      const reserved = txs.find(isEventSettlementReserved);
      if (reserved) { reservedSettlement.value = reserved; return; }
      const list = [];
      for (const t of txs) {
        const opponentUid = mode.value === 'remind' ? t.paidById : t.paidToId;
        if (!targetUid.value) targetUid.value = opponentUid;
        let opponentName = '不明';
        if (opponentUid) {
          const us = await getDoc(doc(db, 'users', opponentUid));
          if (us.exists()) opponentName = us.data().name || '不明';
        }
        list.push({
          id: t.id,
          opponentUid,
          eventName: t.eventName || t.itemName || '精算',
          date: fmtDate(t.createdAt),
          name: opponentName,
          itemName: t.itemName || 'イベント代',
          amount: t.amount || 0,
          status: t.status || 'unpaid',
          requestId: t.settlementBatch?.id || t.approvalRequestId || null, // 画面が見た申請（承認・拒否のときサーバーが突き合わせる）
          remindCount: t.remindCount || 0,
          lastRemindedAt: t.lastRemindedAt || null,
          itemsDetail: t.itemsDetail || [t.itemName],
        });
      }
      items.value = list;
      settlementBatch.value = txs[0]?.settlementBatch || null;
      const statuses = txs.map((t) => t.status || 'unpaid');
      currentStatus.value = statuses.length && statuses.every((s) => s === 'completed')
        ? 'completed'
        : (statuses.includes('awaiting_approval') ? 'awaiting_approval' : 'unpaid');
    } else if (isEventBatch.value) {
      // 🌟 「まとめて」：イベント内で自分が関わる未決済トランザクションを集計
      const eid = eventBatchId.value;
      if (!eid) { loading.value = false; return; }

      // 複合インデックスを避けるため eventId の単一条件で取得し、status はJSで絞る
      const qy = query(collection(db, "transactions"), where("eventId", "==", eid));
      const snap = await getDocs(qy);
      const reserved = snap.docs
        .map((entry) => ({ id: entry.id, ...entry.data() }))
        .find(isEventSettlementReserved);
      if (reserved) { reservedSettlement.value = reserved; return; }
      const list = [];
      const statuses = [];
      for (const d of snap.docs) {
        const data = d.data();
        if ((data.status || 'unpaid') === 'completed') continue;
        // remind(受け取る)=自分が債権者(paidToId) / pay(支払う)=自分が債務者(paidById)
        const isMine = mode.value === 'remind' ? data.paidToId === myUid : data.paidById === myUid;
        if (!isMine) {
          // 🌟 逆向き（同じ相手に対して自分が反対の立場になっている分）を数えておく。
          //    イベントの精算サマリーは相殺した金額を出すので、この画面の額面だけだと
          //    「¥1,000と¥3,000のどちらが本当か」が分からなくなるため、下に補足を出す。
          const otherSide = mode.value === 'remind'
            ? (data.paidById === myUid ? data.paidToId : null)
            : (data.paidToId === myUid ? data.paidById : null);
          if (otherSide && (!route.query.uid || otherSide === route.query.uid)) {
            counterOpenTotal.value += Number(data.amount) || 0;
          }
          continue;
        }

        const opponentUid = mode.value === 'remind' ? data.paidById : data.paidToId;
        // 特定の相手が指定されていれば、その相手の分だけにまとめる（全員合算を防ぐ）
        if (route.query.uid && opponentUid !== route.query.uid) continue;
        if (!targetUid.value) targetUid.value = opponentUid;

        let opponentName = "不明";
        if (opponentUid) {
          const us = await getDoc(doc(db, "users", opponentUid));
          if (us.exists()) opponentName = us.data().name || "不明";
        }

        statuses.push(data.status || 'unpaid');
        list.push({
          id: d.id,
          opponentUid,
          eventName: data.eventName || data.itemName || '精算',
          date: fmtDate(data.createdAt),
          name: opponentName,
          itemName: data.itemName || 'イベント代',
          amount: data.amount || 0,
          status: data.status || 'unpaid',
          requestId: data.settlementBatch?.id || data.approvalRequestId || null,
          remindCount: data.remindCount || 0,
          lastRemindedAt: data.lastRemindedAt || null,
          itemsDetail: data.itemsDetail || [data.itemName]
        });
      }
      // つながらないときは端末にある分だけで返る。見つからなくても「済んだ」とは言えない
      if (!list.length && snap.metadata?.fromCache) throw new Error('通信できていないため、対象が分からない');
      items.value = list;
      // 🌟 申請済み（承認待ち）が混ざっていたら、そのまま「未払い」とは出さない。
      //    以前は常に unpaid 扱いだったので、承認待ちの分にもう一度
      //    支払いリクエストを送れてしまい、相手に同じ依頼が二重に届いた。
      currentStatus.value = statuses.includes('awaiting_approval') ? 'awaiting_approval' : 'unpaid';
    } else {
      // 🌟 単一トランザクション
      if (!transactionId.value) { loading.value = false; return; }

      const docRef = doc(db, "transactions", transactionId.value);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const data = docSnap.data();
        if (isEventSettlementReserved(data)) {
          reservedSettlement.value = { id: docSnap.id, ...data };
          return;
        }
        currentStatus.value = data.status || 'unpaid';
        settlementBatch.value = data.settlementBatch || null; // まとめ精算の一部なら内訳を出す

        const opponentUid = mode.value === 'remind' ? data.paidById : data.paidToId;
        targetUid.value = opponentUid;

        let opponentName = "不明";
        if (opponentUid) {
          const userSnap = await getDoc(doc(db, "users", opponentUid));
          if (userSnap.exists()) opponentName = userSnap.data().name || "不明";
        }

        items.value = [{
          id: docSnap.id,
          opponentUid,
          eventName: data.eventName || data.itemName || '個別精算',
          eventId: data.eventId || '',
          date: fmtDate(data.createdAt),
          name: opponentName,
          itemName: data.itemName,
          amount: data.amount || 0,
          status: data.status || 'unpaid',
          requestId: data.settlementBatch?.id || data.approvalRequestId || null,
          remindCount: data.remindCount || 0,
          lastRemindedAt: data.lastRemindedAt || null,
          itemsDetail: data.itemsDetail || [data.itemName]
        }];
      }
    }
  } catch (error) {
    console.error("詳細データの取得に失敗しました:", error);
    items.value = [];
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
});

const openOverlay = (item) => { selectedItem.value = item; };

// 取引のステータスを一括更新する共通処理
// 取引の作成日時を共通フォーマッタで表示する（今年ならM/D）
const fmtDate = (ts) => formatDate(ts);

// 状態ごとの更新内容は src/lib/transactionPatch.js に集約している。
// 生の { status } を書くと確認の印の消し忘れが起きるので、必ずこの表を通す。
// 'rejected' は相手からの差し戻し＝未払いに戻したうえで確認の印を立てる。
const STATUS_PATCH = {
  unpaid: UNPAID_PATCH,
  rejected: REJECTED_PATCH,
  completed: COMPLETED_PATCH,
  awaiting_approval: AWAITING_PATCH,
};

const savedHere = new Set(); // この画面から書き込めた取引。途中で失敗したあとの、やり直しを通すため
const STALE_MESSAGE = '支払いの状況が変わっています。画面を開き直して確認してください。';
const saveErrorMessage = (error) => {
  if (error?.code === 'stale-payment') return STALE_MESSAGE;
  if (error?.code === 'not-receiver') return '完了にできるのは、お金を受け取る人だけです。支払いの一覧から開き直してください。';
  return serverReason(error);
};
// extraFor(it) を渡すと、状態の更新に項目を足せる（支払い報告の申請IDなど）
const updateAllItems = async (status, extraFor = null) => {
  const patch = STATUS_PATCH[status];
  if (!patch) throw new Error(`未対応の状態です: ${status}`);
  // 書き込む直前に最新を読み直し、イベント全体のまとめて精算に予約された取引なら止める
  const current = [];
  for (const it of items.value) {
    const snapshot = await getDoc(doc(db, "transactions", it.id));
    if (!snapshot.exists()) throw new Error('支払いが見つかりません。画面を開き直してください。');
    current.push({ id: snapshot.id, ...snapshot.data() });
  }
  current.forEach(assertStandardPaymentAllowed);
  // 完了にできるのは受け取る側だけ。画面の向きはURLで決まるので、取引の中身でも確かめる
  if (status === 'completed' && !current.every((t) => t.paidToId === auth.currentUser?.uid)) {
    throw Object.assign(new Error('受け取る側ではない人が完了にしようとした'), { code: 'not-receiver' });
  }
  // 開いている間に相手が記録していたら止める。精算済みの分を確認待ちへ戻すと、二重払いにつながる
  const canSave = (t) => normalizeStatus(t.status) === OPEN || (savedHere.has(t.id) && t.status === status);
  if (!current.every(canSave)) throw Object.assign(new Error(STALE_MESSAGE), { code: 'stale-payment' });
  for (const it of items.value) {
    await updateDoc(doc(db, "transactions", it.id), { ...patch, ...(extraFor ? extraFor(it) : {}) });
    savedHere.add(it.id);
  }
};

// 相手へ通知を送る（宛先が無ければスキップしてエラーを防ぐ）
const notifyOpponent = async (it, type, message, userMessage, extra = {}) => {
  const toUserId = it.opponentUid || targetUid.value;
  if (!toUserId) return;
  await addDoc(collection(db, "notifications"), {
    ...extra,
    toUserId,
    fromUserId: auth.currentUser?.uid || "unknown",
    fromUserName: await getMyName(), // 一人称（あなた）が相手の画面に出ないよう users の名前を使う
    transactionId: it.id,
    type,
    message,
    eventName: it.eventName || null, // 件名を具体的にするため（イベント名）
    itemName: it.itemName || null,   // 取引名
    amount: it.amount || 0,
    userMessage: userMessage || null, // 送信者が添えた自由メッセージ（任意）
    isRead: false,
    createdAt: serverTimestamp()
  });
};

// 🌟 催促ボタン：すでに送っていれば再送の確認を挟む
const openRemind = () => {
  if (alreadyReminded.value) {
    showModal({
      type: 'warning', title: '催促の再送',
      message: `この相手にはすでに ${remindCount.value} 回催促を送っています。\nもう一度催促を送りますか？`,
      showCancel: true, confirmText: 'もう一度送る',
      onConfirm: () => { remindModalOpen.value = true; }
    });
  } else {
    remindModalOpen.value = true;
  }
};

// 🌟 催促（リマインド通知）を相手に送る ＋ 取引に催促回数を記録
const sendReminder = async ({ deadline, message } = {}) => {
  if (submitting.value) return;
  submitting.value = true;
  try {
    const current = [];
    for (const it of items.value) {
      const snapshot = await getDoc(doc(db, "transactions", it.id));
      if (!snapshot.exists()) throw new Error('支払いが見つかりません。画面を開き直してください。');
      current.push({ id: snapshot.id, ...snapshot.data() });
    }
    current.forEach(assertStandardPaymentAllowed);
    for (const it of items.value) {
      await notifyOpponent(
        it,
        'payment_reminder',
        `支払いの催促が届きました（${deadline || '至急'}・¥${(it.amount || 0).toLocaleString()}）`,
        message
      );
      // 取引自体に催促回数・最終催促日時を記録（誰に何回催促したかの正データ）
      await updateDoc(doc(db, "transactions", it.id), {
        remindCount: increment(1),
        lastRemindedAt: serverTimestamp()
      });
      it.remindCount = (it.remindCount || 0) + 1; // 画面表示も即更新
      // グループチャットに経緯を流す（○回目の催促）
      const n = it.remindCount;
      await postPaymentEventByTx(it.id, { text: `${it.name || '相手'}さんへ${n}回目の催促を送りました`, kind: 'reminded', actorUid: auth.currentUser?.uid });
    }
    remindModalOpen.value = false;
    showModal({ type: 'success', title: '催促を送信しました', message: `相手に支払いの催促通知を送りました（通算 ${remindCount.value} 回）。` });
  } catch (error) {
    console.error(error);
    remindModalOpen.value = false;
    showModal({ type: 'error', title: '催促を送れませんでした', message: serverReason(error) });
  } finally {
    submitting.value = false;
  }
};

// 🌟 承認リクエストが届いている時の「承認して完了にする」「リクエストを拒否する」。
//    確定はサーバー側（settlementBatch）。対象の取引全件・お知らせ（承認リクエストの既読化も）・承認履歴を1回で書く。
//    まとめ精算の拒否では、相手がその場で完了にした逆方向の取引もサーバーが取引から集めて未払いに戻す。
const decideItems = async (decision, reason) => {
  const myUid = auth.currentUser?.uid;
  // 承認待ちの分だけを対象にする（イベント単位の画面では未払いの分が混ざることがある）
  const targets = items.value.filter((it) => (it.status || 'unpaid') === 'awaiting_approval');
  if (targets.length === 0) throw Object.assign(new Error('承認待ちの支払いがありません。画面を開き直してください。'), { code: 'failed-precondition' });
  // 画面に出していた金額（まとめ精算は実質額、それ以外は承認待ちの額面の合計）。違えばサーバーが止める
  const shown = isSettleBatch.value ? headlineAmount.value : targets.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
  const result = await decideSettlementApproval({
    decision, items: targets.map((it) => ({ id: it.id, requestId: it.requestId || null })),
    expectedAmount: shown > 0 ? shown : null, reason: reason || '',
  });
  // 保存後の付随処理（チャットの経緯・解決済みの片付け）。遅れても失敗しても、お金の更新は再送しない。
  const jobs = [];
  for (const it of targets) {
    if (decision === 'approved') {
      jobs.push(resolveThreadForTx(myUid, it.opponentUid, it.id)); // 1対1チャットを消す
      // グループチャットに経緯を流す＋全員完了なら片付ける
      jobs.push(postPaymentEventByTx(it.id, { text: `${it.name || '相手'}さんの支払いを承認し、精算しました`, kind: 'approved', actorUid: myUid }).then(() => resolvePaymentThreadByTx(it.id)));
    } else {
      jobs.push(postPaymentEventByTx(it.id, { text: `${it.name || '相手'}さんの支払いを差し戻しました（未払いに戻りました）`, kind: 'rejected', actorUid: myUid }));
    }
  }
  if (decision === 'rejected') {
    for (const tid of result.counterTransactionIds || []) jobs.push(postPaymentEventByTx(tid, { text: COUNTER_REVERT_TEXT, kind: 'rejected', actorUid: myUid }));
  }
  await settlementFollowUps(jobs);
  return result;
};

const approvePayment = () => {
  showModal({
    type: 'warning', title: '支払いの承認',
    message: '相手からの支払いを確認しましたか？\n「承認」すると、この決済が完了します。',
    showCancel: true, confirmText: '承認する',
    withReason: true, reasonPlaceholder: '相手へのひとこと（任意・お礼など）',
    onConfirm: async (reason) => {
      if (submitting.value) return;
      submitting.value = true;
      try {
        await decideItems('approved', reason);
        currentStatus.value = 'completed';
        showModal({
          type: 'success', title: '精算完了', message: '支払いを承認し、精算が完了しました。',
          onConfirm: () => router.push('/')
        });
      } catch (error) {
        console.error(error);
        showModal({ type: 'error', title: '承認できませんでした', message: settlementErrorMessage(error) });
      } finally {
        submitting.value = false;
      }
    }
  });
};

// 🌟 承認リクエストを「拒否」する処理（受け取る側）
const rejectPayment = () => {
  showModal({
    type: 'warning', title: '承認リクエストの拒否',
    message: 'この支払いを拒否しますか？\n相手に通知が届き、未払いに戻るため相手は再度リクエストできます。',
    showCancel: true, confirmText: '拒否する',
    onConfirm: async () => {
      if (submitting.value) return;
      submitting.value = true;
      try {
        const result = await decideItems('rejected');
        const revertedCounter = (result.counterTransactionIds || []).length;
        currentStatus.value = 'unpaid';
        showModal({
          type: 'info', title: '拒否しました',
          message: revertedCounter
            ? 'リクエストを拒否し、相手に通知を送りました。まとめ精算のため、相手が受け取った分も未払いに戻しました。'
            : 'リクエストを拒否し、相手に通知を送りました。',
          onConfirm: () => router.push('/')
        });
      } catch (error) {
        console.error(error);
        showModal({ type: 'error', title: '拒否できませんでした', message: settlementErrorMessage(error) });
      } finally {
        submitting.value = false;
      }
    }
  });
};

const confirmCash = () => {
  if (mode.value === 'remind') {
    showModal({
      type: 'warning', title: '現金の受け取り確認',
      message: 'お金を受け取りましたか？\n相手の支払い状況を「完了」に更新します。',
      showCancel: true, confirmText: '受け取った',
      withReason: true, reasonPlaceholder: '相手へのひとこと（任意・お礼など）',
      onConfirm: async (reason) => {
        if (submitting.value) return;
        submitting.value = true;
        try {
          await updateAllItems('completed');
          const myNm = await getMyName();
          // 🌟 支払った側へ「支払いが完了しました」を届ける
          for (const it of items.value) {
            try { await notifyOpponent(it, 'payment_completed', '受け取りが確認され、精算が完了しました。', reason); } catch (e) {}
            await resolveThreadForTx(auth.currentUser?.uid, it.opponentUid, it.id); // 1対1チャットを消す
            await postPaymentEventByTx(it.id, { text: `${myNm}さんが現金で受け取り、精算しました`, kind: 'completed', actorUid: auth.currentUser?.uid });
            await resolvePaymentThreadByTx(it.id);
          }
          currentStatus.value = 'completed';
          showModal({
            type: 'success', title: '精算完了', message: '受け取りを記録しました。',
            onConfirm: () => router.push('/')
          });
        } catch (error) {
          console.error(error);
          showModal({ type: 'error', title: '記録できませんでした', message: saveErrorMessage(error) });
        } finally {
          submitting.value = false;
        }
      }
    });
  } else {
    showModal({
      type: 'warning', title: '現金の支払い確認',
      message: 'お金を支払いましたか？\n相手に「受け取り完了の承認リクエスト」を送ります。',
      showCancel: true, confirmText: '支払った',
      withReason: true, reasonPlaceholder: 'ひとこと（任意・PayPayで送った等）',
      onConfirm: async (reason) => {
        if (submitting.value) return;
        submitting.value = true;
        try {
          // 報告ごとに申請IDを付ける。承認・拒否のとき「どの報告への判断か」を見分け、古い画面からの操作を止めるため
          const requestIds = new Map(items.value.map((it) => [it.id, makeRequestId()]));
          await updateAllItems('awaiting_approval', (it) => ({ approvalRequestId: requestIds.get(it.id) }));
          const myNm = await getMyName();
          for (const it of items.value) {
            await notifyOpponent(it, 'approval_request', '支払いの承認リクエストが届きました。', reason, { approvalRequestId: requestIds.get(it.id) });
            await postPaymentEventByTx(it.id, { text: `${myNm}さんが支払いました（相手の承認待ち）`, kind: 'paid', actorUid: auth.currentUser?.uid });
          }
          currentStatus.value = 'awaiting_approval'; // 画面のボタンを「承認待ち」に切り替える
          showModal({
            type: 'success', title: '送信しました', message: '承認リクエストを送信しました。相手の確認を待ちます。',
            onConfirm: () => router.push('/')
          });
        } catch (error) {
          console.error(error);
          showModal({ type: 'error', title: '記録できませんでした', message: saveErrorMessage(error) });
        } finally {
          submitting.value = false;
        }
      }
    });
  }
};
</script>

<style scoped>
/* 基本スタイル */
.payment-detail-container { width: 100%; background-color: var(--c-bg); display: flex; flex-direction: column; box-sizing: border-box; overflow-x: hidden; }
.detail-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%); position: sticky; top: 60px; z-index: 100; border-radius: 0 0 24px 24px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); margin-bottom: 15px; }
.back-btn { background: none; border: none; font-size: 32px; color: var(--c-ink); cursor: pointer; padding: 0; display: flex; align-items: center; transition: 0.2s; }
.back-btn:active { transform: scale(0.9); }
.title { font-size: 18px; font-weight: 900; margin: 0; color: var(--c-ink); flex: 1; text-align: center; }
.spacer { width: 32px; }
.content { padding: 8px var(--pad) 28px; width: 100%; box-sizing: border-box; }
.state-msg { text-align: center; padding: 48px 16px; color: var(--c-text-sub); font-weight: var(--fw-medium); }
.reserved-box { margin: 18px 0; padding: 22px 18px; border: 1px solid var(--c-line); border-radius: var(--r-lg); background: var(--c-surface); text-align: center; }
.reserved-box h2 { margin: 0 0 10px; color: var(--c-ink); font-size: 18px; }
.reserved-box p { margin: 0; color: var(--c-text-sub); font-size: 13px; line-height: 1.7; }
.reserved-box__button { margin-top: 18px; background: var(--c-brand); color: #fff; }
.summary-card { padding: 22px; border-radius: var(--r-lg); color: white; text-align: center; margin-bottom: 18px; box-shadow: var(--shadow-card); }
.blue-mode { background: var(--c-receive); }
.orange-mode { background: var(--c-pay); }
.total-amount { font-size: 36px; font-weight: bold; margin: 5px 0; color: inherit; }
.remind-status { display: inline-block; margin-top: 8px; padding: 4px 12px; border-radius: 999px; background: rgba(255,255,255,0.22); font-size: 12px; font-weight: 800; }
.section-sub { font-size: 16px; font-weight: bold; color: var(--c-text); margin: 20px 0 10px; text-align: left; }
.footer-actions { display: flex; flex-direction: column; gap: 10px; margin-top: 30px; }
.method-btn { width: 100%; padding: 15px; border-radius: 14px; border: none; font-weight: bold; cursor: pointer; transition: 0.2s; }
.method-btn:active:not(:disabled) { transform: scale(0.98); }

/* 🌟 ボタンの出し分け用スタイル追加 */
.cash { background-color: var(--c-brand); color: white; }
.approve { background-color: var(--c-brand); color: white; box-shadow: 0 4px 12px rgba(5,150,105,0.3); }
.reject { background-color: #fff; border: 1.5px solid var(--c-danger); color: var(--c-danger); }
.reject:active:not(:disabled) { background-color: var(--c-danger-weak); }
.remind-btn { background-color: var(--c-receive); color: #fff; margin-top: 10px; }
.remind-btn:active:not(:disabled) { transform: scale(0.98); }
.disabled-btn { background-color: var(--c-line-strong); color: var(--c-text-strong); cursor: not-allowed; }
.method-btn:disabled { opacity: 0.6; cursor: not-allowed; }

/* まとめ精算の相殺の内訳 */
.offset-note {
  background: var(--c-surface); border: 1px solid var(--c-line);
  border-radius: var(--r-md); padding: 13px 15px; margin-bottom: 14px;
}
.offset-note__title { margin: 0 0 5px; font-size: 12px; font-weight: var(--fw-black); color: var(--c-text-sub); }
.offset-note__text { margin: 0; font-size: 13.5px; line-height: 1.6; font-weight: var(--fw-bold); color: var(--c-ink); }
.offset-note__sub { margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--c-text-sub); font-weight: var(--fw-medium); }
.offset-note__link { margin-top: 8px; padding: 0; background: none; border: none; font-size: 12.5px; font-weight: var(--fw-bold); color: var(--c-brand-strong, var(--c-brand)); cursor: pointer; }

/* 承認待ちバナー */
.await-banner {
  display: flex; gap: 12px; align-items: flex-start;
  background: var(--c-pay-weak); border: 1px solid #fcd9a5;
  border-radius: var(--r-md); padding: 14px 16px; 
  margin-top: 24px;   /* ← 💡 ここに上の余白を追加（お好みで 16px〜32px などに調整してください） */
  margin-bottom: 6px;
  color: var(--c-pay-strong);
}
.await-banner--action { background: var(--c-brand-weak); border-color: #a7e3c8; color: var(--c-brand-strong); }
.await-banner__icon { flex-shrink: 0; margin-top: 1px; }
.await-banner__body { min-width: 0; }
.await-banner__title { font-size: 14px; font-weight: var(--fw-bold); margin: 0 0 3px; }
.await-banner__text { font-size: 12px; line-height: 1.5; opacity: 0.92; margin: 0; }

.consult-section { margin-top: 18px; }
.consult-btn {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  background: #fff; color: var(--c-text, #1f2937);
  border: 1px solid var(--c-border, #e5e7eb);
}
.consult-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.consult-note { margin: 8px 2px 0; font-size: 12px; color: var(--c-text-sub, #6b7280); text-align: center; }

.completed-section { margin-top: 30px; }
.completed-card { background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 16px; padding: 25px; text-align: center; color: #166534; box-shadow: 0 4px 10px rgba(0,0,0,0.02); }
.completed-icon { font-size: 32px; display: block; margin-bottom: 10px; }
.completed-title { font-size: 16px; font-weight: bold; margin: 0 0 5px 0; }
.completed-date { font-size: 12px; opacity: 0.8; margin: 0; }

.overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: var(--c-overlay); display: flex; align-items: flex-end; z-index: 3000;  padding-bottom: var(--frame-inset-y);}
.overlay-content { background: white; width: 100%; max-width: var(--app-max); margin: 0 auto; padding: 30px; border-radius: 30px 30px 0 0; position: relative; }
.close-overlay { position: absolute; top: 15px; right: 15px; font-size: 24px; border: none; background: none; color: var(--c-line-strong); }
.main-btn { width: 100%; padding: 15px; border-radius: 14px; border: none; background: var(--c-text); color: white; font-weight: bold; margin-top: 20px; }
</style>
