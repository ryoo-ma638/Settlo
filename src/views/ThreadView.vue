<template>
  <div class="thread">
    <PageHeader :title="label" />

    <main ref="scrollArea" class="thread__body">
      <div v-if="loading" class="thread__empty">読み込み中…</div>
      <template v-else>
        <!-- グループ（みんなの精算）の進捗：誰が払ったか・X/Y -->
        <section v-if="isGroup" class="gprog">
          <div class="gprog__head">
            <span class="gprog__count">{{ progressText }}</span>
            <button class="gprog__link" @click="goToPayScreen">支払い画面へ ›</button>
          </div>
          <template v-if="progressState === 'ready'">
            <div class="gprog__bar"><div class="gprog__fill" :style="{ width: progressTotal ? (progressDone / progressTotal * 100) + '%' : '0%' }"></div></div>
            <p class="gprog__split">割り勘の内訳（1人ずつの負担額）</p>
            <div class="gprog__people">
              <span v-for="p in payStatus" :key="p.uid" class="gperson" :class="{ 'is-done': p.done }">
                <svg v-if="p.done" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"/></svg>
                <svg v-else viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/></svg>
                <span class="gperson__name">{{ p.name }}</span>
                <span class="gperson__amt tnum">¥{{ (p.amount || 0).toLocaleString() }}</span>
                <span class="gperson__tag">{{ p.done ? '精算済み' : '未払い' }}</span>
              </span>
            </div>
          </template>
        </section>

        <p v-else class="thread__hint">{{ label }}のやりとりです。</p>
        <button v-if="!isGroup && txId" class="thread__paylink" @click="goToPayScreen">この件の支払い画面へ ›</button>

        <template v-for="m in messages" :key="m.id">
          <!-- システム行（経緯：催促・支払い・承認・拒否・完了） -->
          <div v-if="m.system" class="sysmsg">{{ m.text }}</div>
          <!-- 通常メッセージ -->
          <div v-else class="msg" :class="m.fromUid === myUid ? 'msg--mine' : 'msg--theirs'">
            <span v-if="m.fromUid !== myUid" class="msg__name">{{ m.fromName || '相手' }}</span>
            <div class="msg__bubble">{{ m.text }}</div>
            <span v-if="readLabel(m)" class="msg__read">{{ readLabel(m) }}</span>
          </div>
        </template>
        <div v-if="loadFailed" class="thread__empty" role="alert">会話を読み込めていません。通信できているか確かめて、画面を開き直してください。</div>
        <div v-else-if="messages.length === 0" class="thread__empty">まだメッセージはありません。</div>
      </template>
    </main>

    <!-- 失敗などの知らせ。この画面は共通のシェルの外で開くので、ここにも置く。
         下の欄（承認・下書き・定型文・入力）は高さが変わるため、そのすぐ上に出す -->
    <div class="thread__toast"><GlobalToast inline /></div>

    <div v-if="canApprove" class="thread__approve">
      <p class="thread__approve-text">この支払いはあなたの承認待ちです。内容を確認したら、ここで承認・拒否できます。</p>
      <div class="thread__approve-btns">
        <button class="thread__approve-ok" :disabled="approving" @click="approveTx">承認する</button>
        <button class="thread__approve-ng" :disabled="approving" @click="rejectTx">拒否する</button>
      </div>
    </div>

    <!-- 返信の下書き。条件を選ぶと文案が出る。入力欄に入れるだけで、送信は本人が行う -->
    <div v-if="replyTx" class="rh">
      <button class="rh__toggle" data-tour="rh-toggle" @click="replyOpen = !replyOpen">
        {{ replyOpen ? '返信の下書きを閉じる' : 'AIと返信を考える' }}
      </button>
      <div v-if="replyOpen" class="rh__body">
        <p class="rh__note">条件を選ぶと文案が出ます。入力欄に入るだけで、送信はご自身で行います。</p>

        <p class="rh__label">支払い方法</p>
        <div class="rh__row">
          <button class="rh__chip" :class="{ 'is-on': replyMethodMode === 'ask' }" @click="setMethodMode('ask')">相手に聞く</button>
          <button class="rh__chip" :class="{ 'is-on': replyMethodMode === 'specified' }" @click="setMethodMode('specified')">指定する</button>
        </div>

        <template v-if="replyMethodMode === 'specified'">
          <p class="rh__label">使える方法</p>
          <div class="rh__row">
            <button v-for="m in METHODS" :key="'a'+m.key" class="rh__chip"
              :class="{ 'is-on': replyAllowed.includes(m.key) }" @click="toggleMethod('allow', m.key)">{{ m.name }}</button>
          </div>
          <p class="rh__label">使わない方法</p>
          <div class="rh__row">
            <button v-for="m in METHODS" :key="'b'+m.key" class="rh__chip"
              :class="{ 'is-ng': replyBlocked.includes(m.key) }" @click="toggleMethod('block', m.key)">{{ m.name }}</button>
          </div>
        </template>

        <p class="rh__label">期限（任意）</p>
        <input v-model="replyDueDate" class="rh__date" type="text" maxlength="20" placeholder="例：9月20日" />

        <p v-for="c in replyConflicts" :key="c" class="rh__warn">{{ c }}</p>

        <template v-if="replySuggestions.length">
          <p class="rh__label">返信案</p>
          <button v-for="r in replySuggestions" :key="r.label" class="rh__sug" @click="useSuggestion(r.text)">
            <span class="rh__sug-label">{{ r.label }}</span>
            <span class="rh__sug-text">{{ r.text }}</span>
          </button>
        </template>

        <!-- ここから先はAIに相談する分。会話の流れを読んだうえで文案を作る。
             送るのは匿名にした会話と、上で選んだ条件だけ。名前は送らない。 -->
        <div class="rh__ai">
          <button class="btn-brand rh__ai-btn" data-tour="rh-ai" :disabled="aiLoading" @click="askAi">
            <svg class="rh__ai-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M8 3h8" />
              <circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none" />
            </svg>
            {{ aiLoading ? 'AIが会話を読んでいます…' : 'AIに相談する' }}
          </button>
          <p class="rh__ai-note">やりとりの内容から文案を作ります。名前は送らず、相手は「参加者1」のように置き換えます。</p>
          <p v-if="aiError" class="rh__warn">{{ aiError }}</p>

          <template v-if="aiResult">
            <p v-if="aiResult.summary" class="rh__ai-summary">{{ aiResult.summary }}</p>

            <template v-if="aiResult.issues.length">
              <p class="rh__label">気をつける点</p>
              <div v-for="(issue, i) in aiResult.issues" :key="'i'+i" class="rh__ai-issue">
                <span class="rh__ai-issue-title">{{ issue.title }}</span>
                <span v-if="issue.confidence !== 'high'" class="rh__ai-guess">推測</span>
                <span v-if="issue.detail" class="rh__ai-issue-detail">{{ issue.detail }}</span>
              </div>
            </template>

            <template v-if="aiResult.missingInformation.length">
              <p class="rh__label">分からなかったこと</p>
              <p v-for="(m, i) in aiResult.missingInformation" :key="'m'+i" class="rh__ai-missing">{{ m }}</p>
            </template>

            <template v-if="aiResult.replySuggestions.length">
              <p class="rh__label">AIの返信案</p>
              <button v-for="(r, i) in aiResult.replySuggestions" :key="'s'+i" class="rh__sug rh__sug--ai" @click="useSuggestion(r.text)">
                <span class="rh__sug-label">{{ r.label }}</span>
                <span class="rh__sug-text">{{ r.text }}</span>
              </button>
            </template>
          </template>
        </div>
      </div>
    </div>

    <div class="thread__quick">
      <button v-for="q in QUICK_REPLIES" :key="q" class="quick-chip" :disabled="sending" @click="send(q)">{{ q }}</button>
    </div>

    <footer class="thread__compose">
      <textarea
        v-model="draft"
        class="thread__input"
        rows="1"
        maxlength="500"
        placeholder="メッセージを入力"
        @keydown.enter.exact.prevent="send()"
      ></textarea>
      <button class="thread__send" :disabled="!draft.trim() || sending" @click="send()" aria-label="送信">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" />
        </svg>
      </button>
    </footer>
  </div>
</template>

<script setup>
import { serverReason, unknownEmptyWatcher } from '@/lib/failureReason';
import { ref, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { markTrailDone } from '@/lib/trailProgressSignal.js';
import { useRoute, useRouter } from 'vue-router';
import { db, auth, functions } from '@/firebase';
import {
  collection, query, where, orderBy, onSnapshot, addDoc, getDocs, doc, getDoc, setDoc, updateDoc, serverTimestamp, arrayUnion, increment,
} from 'firebase/firestore';
import { computed } from 'vue';
import PageHeader from '../components/PageHeader.vue';
import GlobalToast from '../components/GlobalToast.vue';
import { ensureThread, resolveThreadForTx, postPaymentEventByTx } from '@/lib/thread';
import { getUserName } from '@/lib/userName';
import { groupReadLabel, lastReadMessageId } from '@/lib/readReceipt';
import { buildConditionalReplySuggestions, normalizeReplyConditions } from '@/lib/aiConsultation';
import { COUNTER_REVERT_TEXT } from '@/lib/settlement';
import { decideSettlementApproval, settlementErrorMessage } from '@/lib/settlementApi';
import { settlementFollowUps } from '@/lib/settlementEffects';
import { showToast, hideToast, showLateFailure } from '@/lib/toast';
import { httpsCallable } from 'firebase/functions';

// クイック返信の定型文
const QUICK_REPLIES = ['ありがとう！', '確認しました', 'もう少し待って', 'OKです'];

// 返信の下書き。支払い方法と期限だけを条件にし、金額や状況は推測しない。
// 出した文案は入力欄へ入れるだけで、送信は本人が行う（勝手に送らない）。
const METHODS = [{ key: 'paypay', name: 'PayPay' }, { key: 'cash', name: '現金' }, { key: 'bank', name: '銀行振込' }];
const replyOpen = ref(false);
const replyRole = ref('receiver');
const replyMethodMode = ref('ask');
const replyAllowed = ref([]);
const replyBlocked = ref([]);
const replyDueDate = ref('');

// 「相手に聞く」と方法の指定は同時に選べない（条件が矛盾するため）
const setMethodMode = (mode) => {
  replyMethodMode.value = mode;
  if (mode === 'ask') { replyAllowed.value = []; replyBlocked.value = []; }
};
const toggleMethod = (kind, key) => {
  const list = kind === 'allow' ? replyAllowed : replyBlocked;
  const other = kind === 'allow' ? replyBlocked : replyAllowed;
  const i = list.value.indexOf(key);
  if (i >= 0) { list.value.splice(i, 1); return; }
  const j = other.value.indexOf(key);
  if (j >= 0) other.value.splice(j, 1);  // 「使える」と「使わない」の両方には入れない
  list.value.push(key);
};
const useSuggestion = (text) => { draft.value = text; replyOpen.value = false; };

const replyConditions = () => ({
  role: replyRole.value, methodMode: replyMethodMode.value,
  allowedMethods: replyAllowed.value, blockedMethods: replyBlocked.value,
  dueDate: replyDueDate.value,
});
// AIに相談する分。会話の本文は送らず、取引IDと条件だけを渡す。
// 会話を読んで匿名化するのはサーバー側（当事者かどうかもそこで確かめる）。
const aiLoading = ref(false);
const aiError = ref('');
const aiResult = ref(null);

const askAi = async () => {
  if (!replyTxId.value || aiLoading.value) return;
  aiLoading.value = true;
  aiError.value = '';
  try {
    const call = httpsCallable(functions, 'consultPaymentReply');
    const res = await call({
      transactionId: replyTxId.value,
      subject: label.value || '',
      replyConditions: replyConditions(),
    });
    aiResult.value = res.data;
    markTrailDone('chat'); // お試しの案内へ「やってみた」と伝える
  } catch (error) {
    console.error('AI相談エラー:', error);
    aiError.value = serverReason(error, '返信案を作れませんでした。時間をおいて、もう一度お試しください。');
  } finally {
    aiLoading.value = false;
  }
};

// 条件を変えたら、前の結果は消す（古い条件の文案が残らないように）
watch([replyMethodMode, replyAllowed, replyBlocked, replyDueDate], () => { aiResult.value = null; }, { deep: true });

const replySuggestions = computed(() => buildConditionalReplySuggestions({
  conditions: replyConditions(), amount: Number(replyTx.value?.amount) || 0,
}));
const replyConflicts = computed(() => normalizeReplyConditions(replyConditions()).conflicts);

const route = useRoute();
const router = useRouter();
// この画面が受け持つ会話と、開いたときに渡された内容。開いたときに1回だけ決める。
// 読み込みの途中で別の会話へ移ったあとに URL を見直すと、移った先の一言をこの会話へ書いてしまう。
const threadId = route.params.id;
const opened = { ...route.query };
const label = ref(opened.label || '取引の件');
const otherUid = ref(opened.other || '');
const otherName = ref(opened.otherName || '相手');
const eventId = opened.eventId || null;

const myUid = auth.currentUser?.uid || '';
const myName = ref('メンバー'); // 実際の名前は onMounted で users から入れる

const messages = ref([]);
const draft = ref('');
const loading = ref(true);
const loadFailed = ref(false); // 読み込めていないのに「まだメッセージはありません」と出さない
const sending = ref(false);
const scrollArea = ref(null);
let unsub = null;
let left = false; // この画面を離れたか

// 自分のメッセージのうち、相手が読んだ最後の1件（そこに「既読」を出す＝1対1）
const lastReadMineId = computed(() => lastReadMessageId(messages.value, myUid, otherUid.value));

// 既読の表示。グループは相手が1人に決まらないので「既読 2人」（全員なら「全員既読」）にする。
const readLabel = (m) => {
  if (!m || m.fromUid !== myUid) return '';
  if (isGroup.value) return groupReadLabel(m, myUid, groupParticipants.value);
  return m.id === lastReadMineId.value ? '既読' : '';
};

// 承認待ちの取引（返信画面から承認/拒否できるように）
const txId = opened.tx || '';
const txData = ref(null);

let unsubTx = null;
const approving = ref(false);
const canApprove = computed(() => !isGroup.value && txData.value && txData.value.status === 'awaiting_approval' && txData.value.paidToId === myUid);

// 🌟 グループ（支払い1件＝みんなの精算）チャットの状態
const isGroup = ref(false);
const groupParticipants = ref([]);
const payEventId = ref(null);
const progressDone = ref(0);
const progressTotal = ref(0);
const progressState = ref('ready'); // 'loading' / 'failed' / 'ready'。端末にある分だけで「1人中 0人」のように数えない
const progressText = computed(() => ({ loading: '精算の状況を読み込み中…', failed: '精算の状況を読み込めていません' }[progressState.value]
  || `${progressTotal.value}人中 ${progressDone.value}人が精算済み`));
const payStatus = ref([]); // 誰が払ったか [{ uid, name, amount, done }]
const payTxs = ref([]);    // この件の取引（支払い画面への遷移に使う）

// 🌟 みんなの精算（グループ）のチャットでは、自分が当事者の取引を1件選ぶ。
//    返信の下書きとAIは「自分の1件」について考えるので、これが無いと
//    グループのチャットだけ下書きもAIも使えなかった。
const myTx = computed(() => (payTxs.value || []).find(
  (t) => t && (t.paidById === myUid || t.paidToId === myUid),
) || null);
// 下書きとAIが見る取引。1対1は URL の指定、グループは自分の1件。
const replyTx = computed(() => txData.value || myTx.value);
const replyTxId = computed(() => txId || myTx.value?.id || '');

// 返信の下書きの「立場」は取引から自動で決める（自分が債務者なら払う側）
watch(replyTx, (t) => {
  if (t) replyRole.value = t.paidById === myUid ? 'payer' : 'receiver';
}, { immediate: true });

let unsubPay = null;

// 承認・拒否はサーバー側（settlementBatch）が取引・お知らせ・承認履歴を1回で確定する。
// まとめ精算の1件から押しても、同じまとめの全件（相殺に使った逆方向の取引も）がそろって扱われる。
const decideTx = async (decision) => {
  const t = txData.value || {};
  const shown = Number(t.settlementBatch?.net ?? t.amount);
  const result = await decideSettlementApproval({
    decision,
    items: [{ id: txId, requestId: t.settlementBatch?.id || t.approvalRequestId || null }],
    expectedAmount: Number.isFinite(shown) && shown > 0 ? shown : null,
  });
  // 保存後の付随処理（チャットの経緯・解決済みの片付け）。遅れても失敗しても、お金の更新は再送しない。
  const jobs = [];
  if (decision === 'approved') {
    for (const tid of result.transactionIds || []) {
      jobs.push(postPaymentEventByTx(tid, { text: `${otherName.value}さんの支払いを承認し、精算しました`, kind: 'approved', actorUid: myUid }));
      jobs.push(resolveThreadForTx(myUid, otherUid.value, tid)); // 解決したのでチャットを消す
    }
  } else {
    for (const tid of result.transactionIds || []) jobs.push(postPaymentEventByTx(tid, { text: `${otherName.value}さんの支払いを差し戻しました（未払いに戻りました）`, kind: 'rejected', actorUid: myUid }));
    for (const tid of result.counterTransactionIds || []) jobs.push(postPaymentEventByTx(tid, { text: COUNTER_REVERT_TEXT, kind: 'rejected', actorUid: myUid }));
  }
  await settlementFollowUps(jobs);
  return result;
};
// 失敗を知らせる。別の画面へ移ったあとなら、何の件かを付ける
const tellFailure = (title, message) => {
  if (left) showLateFailure(label.value, title, '');
  else showToast(message, 4000);
};
const approveTx = async () => {
  if (!txId || approving.value) return;
  approving.value = true;
  hideToast();
  try { await decideTx('approved'); }
  catch (e) { console.error('承認エラー:', e); tellFailure('承認できませんでした', settlementErrorMessage(e, '承認できませんでした。電波状況を確認してもう一度お試しください。')); }
  finally { approving.value = false; }
};
const rejectTx = async () => {
  if (!txId || approving.value) return;
  approving.value = true;
  hideToast();
  try { await decideTx('rejected'); }
  catch (e) { console.error('拒否エラー:', e); tellFailure('拒否できませんでした', settlementErrorMessage(e, '拒否できませんでした。電波状況を確認してもう一度お試しください。')); }
  finally { approving.value = false; }
};

const scrollToBottom = () => nextTick(() => {
  const el = scrollArea.value;
  if (el) el.scrollTop = el.scrollHeight;
});

// 会話の情報を読む。圏外なら、つながって中身が分かるまで待つ。
// 分からないまま進むと、割り勘の会話を1対1として保存し直し、ほかの人が会話から外れてしまう。
const readThread = async () => {
  const threadRef = doc(db, 'threads', threadId);
  try {
    return await getDoc(threadRef);
  } catch (e) {
    if (e?.code !== 'unavailable' || left) throw e;
    loadFailed.value = true; // 待っている間も「読み込み中」のままにしない
    loading.value = false;
    return new Promise((resolve, reject) => {
      unsub = onSnapshot(threadRef, { includeMetadataChanges: true }, (d) => {
        if (!d.exists() && d.metadata?.fromCache) return;
        unsub();
        resolve(d);
      }, reject);
    });
  }
};

onMounted(async () => {
  if (!myUid || !threadId) { loading.value = false; return; }
  try {
    // 自分の表示名を実データで補完
    myName.value = await getUserName(myUid);

    // 🌟 既存スレッドを読み、グループ（支払い1件）チャットかどうかを判定
    let existingData = null;
    try {
      const existing = await readThread();
      if (existing.exists()) {
        existingData = existing.data();
        const saved = existingData.subjectLabel;
        if (saved && saved !== '取引の件' && (!opened.label || opened.label === '取引の件')) label.value = saved;
        // チャット一覧から開いたときは相手UIDが渡ってこないので、参加者から補う
        // （空のまま ensureThread を呼ぶと participants が壊れ、相手の一覧から会話が消える）
        // 1対1の相手は、会話に保存してある参加者から決める
        const members = existingData.participants || [];
        const found = members.find((u) => u && u !== myUid);
        const replaced = !!found && members.length <= 2 && !!otherUid.value && otherUid.value !== found;
        if (found && (!otherUid.value || replaced)) otherUid.value = found;
        const savedName = existingData.participantNames?.[otherUid.value];
        if (replaced) otherName.value = savedName || '相手';
        else if (savedName && (!opened.otherName || otherName.value === '相手')) otherName.value = savedName;
        // グループ判定
        if (existingData.type === 'payment' || (existingData.participants || []).length > 2) {
          isGroup.value = true;
          groupParticipants.value = existingData.participants || [];
          payEventId.value = existingData.eventId || null;
        }
      }
    } catch (e) {}

    // グループチャットは既に存在するので ensureThread（1対1用）は呼ばない
    // 相手が分からないときも作らない（participants が [自分, ''] になるのを防ぐ）
    if (!isGroup.value && otherUid.value) {
      const saving = ensureThread(threadId, { myUid, myName: myName.value, otherUid: otherUid.value, otherName: otherName.value, label: label.value, eventId });
      // 圏外では保存が終わらない。会話がもうあるなら、待たずに中身を読みに行く
      if (existingData) saving.catch((e) => console.error('会話の情報を保存できませんでした:', e));
      else await saving;
    }
    // グループチャット：紐づく取引を購読して進捗（誰が払ったか・X/Y）を出す。
    // 🌟 まとめて引かず、1件ずつ購読する。
    //    まとめて引くと、1件でも読めない取引があったときに全部返ってこなくなり、
    //    内訳も返信の下書きも出なくなってしまう。1件ずつなら読めた分だけ出せる。
    if (isGroup.value && threadId.startsWith('pay-')) {
      const names = existingData?.participantNames || {};
      const ids = (existingData?.transactionIds || []).filter(Boolean);
      progressState.value = 'loading';
      const apply = (rows) => {
        const txs = ids.map((id) => rows.get(id)).filter(Boolean);
        payTxs.value = txs;
        progressTotal.value = txs.length;
        progressDone.value = txs.filter((t) => (t.status || 'unpaid') === 'completed').length;
        payStatus.value = txs.map((t) => ({ uid: t.paidById, name: names[t.paidById] || '相手', amount: t.amount || 0, done: (t.status || 'unpaid') === 'completed' }));
      };
      if (ids.length) {
        const rows = new Map();
        const waiting = new Set(ids); // まだ何も届いていない取引
        const missing = new Set(); // つながらず、端末にも無い取引
        const update = (id, notRead = false) => {
          waiting.delete(id);
          if (notRead) missing.add(id); else missing.delete(id);
          progressState.value = missing.size ? 'failed' : (waiting.size ? 'loading' : 'ready');
          apply(rows);
        };
        const stops = ids.map((id) => onSnapshot(doc(db, 'transactions', id), { includeMetadataChanges: true }, (d) => {
          if (d.exists()) rows.set(id, { id, ...d.data() }); else rows.delete(id);
          update(id, !d.exists() && !!d.metadata?.fromCache);
        }, () => { rows.delete(id); update(id); }));
        unsubPay = () => stops.forEach((stop) => stop());
      } else {
        // 古いチャットには取引の控えが無いので、これまでどおり引く
        const hid = threadId.slice(4);
        const isTxUnknown = unknownEmptyWatcher();
        unsubPay = onSnapshot(query(collection(db, 'transactions'), where('historyId', '==', hid)), { includeMetadataChanges: true }, (snap) => {
          const rows = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
          ids.splice(0, ids.length, ...rows.keys()); // 届くたびに入れ替える（足していくと、同じ人を2回数える）
          progressState.value = isTxUnknown(snap, true) ? 'failed' : 'ready'; // 一部だけ端末にあるときも、数えずに待つ
          apply(rows);
        }, () => { progressState.value = 'failed'; });
      }
    }

    // 承認待ちの取引なら、その状態を購読して承認/拒否バーを出す（1対1のみ）
    if (txId && !isGroup.value) {
      unsubTx = onSnapshot(doc(db, 'transactions', txId), (d) => { txData.value = d.exists() ? d.data() : null; }, () => {});
    }

    // 最初の一言（お知らせに添えられたメッセージ）を種として1件目に置く（重複しないよう固定ID）
    const seedText = opened.seedText;
    if (seedText) {
      const seedRef = doc(db, 'threads', threadId, 'messages', 'opening');
      const exists = await getDoc(seedRef);
      if (!exists.exists()) {
        await setDoc(seedRef, {
          fromUid: opened.seedFrom || otherUid.value,
          fromName: opened.seedFromName || otherName.value,
          text: seedText,
          suppressPush: true,
          createdAt: serverTimestamp(),
          readBy: [opened.seedFrom || otherUid.value],
        });
      }
    }

    const q = query(collection(db, 'threads', threadId, 'messages'), orderBy('createdAt', 'asc'));
    const isUnknown = unknownEmptyWatcher();
    let shown = false;
    unsub = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      messages.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      loadFailed.value = isUnknown(snap);
      loading.value = false;
      if (loadFailed.value) return;
      // 会話の中身が出たところで、自分の未読を0にする（読み込みの途中で離れたら、未読のまま残す）
      const first = !shown;
      shown = true;
      if (first) updateDoc(doc(db, 'threads', threadId), { [`unread.${myUid}`]: 0 }).catch(() => {});
      if (first || snap.docChanges().length) scrollToBottom(); // 通信の状態が変わっただけのときは、読んでいる位置を動かさない
      // 相手のメッセージを既読にする（自分がまだ読んでいないもの）
      snap.docs.forEach((d) => {
        const m = d.data();
        if (m.fromUid !== myUid && !(m.readBy || []).includes(myUid)) {
          updateDoc(d.ref, { readBy: arrayUnion(myUid) }).catch(() => {});
        }
      });
    }, (e) => { console.error('スレッド購読エラー:', e); loadFailed.value = true; loading.value = false; });
    // 読み込みの途中で離れていたら購読を残さない（見ていない会話が既読になるのを防ぐ）
    if (left) stopListening();
  } catch (e) {
    console.error('スレッド初期化エラー:', e);
    loadFailed.value = true;
    loading.value = false;
  }
});

const stopListening = () => { if (unsub) unsub(); if (unsubTx) unsubTx(); if (unsubPay) unsubPay(); };
onUnmounted(() => { left = true; stopListening(); });

// この件の「支払いできる画面」へ。イベント詳細ではなく決済詳細（払う/受け取る画面）に飛ばす。
const goToPayScreen = () => {
  if (isGroup.value) {
    // 自分が払う側なら自分の取引の支払い画面へ、受け取る側なら相手の取引（催促/承認）画面へ
    const mine = payTxs.value.find((t) => t.paidById === myUid && (t.status || 'unpaid') !== 'completed');
    if (mine) { router.push(`/payment-detail/unpaid-${mine.id}`); return; }
    const owed = payTxs.value.find((t) => t.paidToId === myUid && (t.status || 'unpaid') !== 'completed');
    if (owed) { router.push(`/payment-detail/waiting-${owed.id}`); return; }
    router.push('/payment'); // 全部完了なら支払い画面トップへ
    return;
  }
  if (txId) {
    const prefix = txData.value && txData.value.paidToId === myUid ? 'waiting' : 'unpaid';
    router.push(`/payment-detail/${prefix}-${txId}`);
  }
};

const send = async (preset) => {
  const usePreset = typeof preset === 'string';
  const text = (usePreset ? preset : draft.value).trim();
  if (!text || sending.value || !myUid) return;
  sending.value = true;
  hideToast();
  if (!usePreset) draft.value = '';
  try {
    await addDoc(collection(db, 'threads', threadId, 'messages'), {
      fromUid: myUid, fromName: myName.value, text,
      createdAt: serverTimestamp(), readBy: [myUid],
    });
    try {
      const patch = { lastMessage: text, updatedAt: serverTimestamp(), [`unread.${myUid}`]: 0, hiddenBy: [] };
      if (isGroup.value) {
        // グループは自分以外の全参加者の未読を+1
        groupParticipants.value.forEach((u) => { if (u && u !== myUid) patch[`unread.${u}`] = increment(1); });
      } else {
        patch[`unread.${otherUid.value}`] = increment(1); // 相手の未読を+1
      }
      await updateDoc(doc(db, 'threads', threadId), patch);
    } catch (e) {}
  } catch (e) {
    console.error('メッセージ送信エラー:', e);
    if (!usePreset) draft.value = text; // 失敗時は入力を戻す
    // ここへ来るのは権限が無いときなど。圏外では失敗にならず、つながるまで待ち続ける
    tellFailure('送信できませんでした', '送信できませんでした。画面を開き直して、もう一度お試しください。');
  } finally {
    sending.value = false;
  }
};
</script>

<style scoped>
/* #app(スマホ=100dvh / PC=100dvh-48px・overflow:hidden)にぴったり収める。
   100dvh固定だとPCで下48pxがはみ出て入力欄が切れるため 100% にする。 */
.thread { display: flex; flex-direction: column; height: 100%; background: var(--c-bg); }
.thread__body { flex: 1; overflow-y: auto; padding: 12px var(--pad) 16px; display: flex; flex-direction: column; gap: 10px; }
.thread__toast { position: relative; flex: none; height: 0; z-index: 30; } /* 高さを取らず、上の会話に重ねて出す */
.thread__hint { text-align: center; font-size: 12px; color: var(--c-text-faint); font-weight: var(--fw-medium); margin: 4px 0 10px; }
.thread__empty { text-align: center; color: var(--c-text-faint); font-size: 14px; padding: 32px 0; }

/* この件の支払い画面へ（1対1） */
.thread__paylink {
  align-self: center; margin: 2px 0 8px; padding: 7px 16px;
  background: var(--c-brand-weak); color: var(--c-brand-strong);
  border-radius: var(--r-pill); font-size: 12.5px; font-weight: var(--fw-bold);
}

/* グループ（みんなの精算）の進捗カード */
.gprog { background: var(--c-surface); border: 1px solid var(--c-line); border-radius: var(--r-lg); padding: 14px; margin-bottom: 8px; }
.gprog__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.gprog__count { font-size: 13px; font-weight: var(--fw-black); color: var(--c-ink); }
.gprog__link { font-size: 12px; font-weight: var(--fw-bold); color: var(--c-brand-strong); flex-shrink: 0; }
.gprog__bar { height: 7px; background: var(--c-surface-2); border-radius: 999px; overflow: hidden; }
.gprog__fill { height: 100%; background: var(--c-brand); border-radius: 999px; transition: width 0.3s ease; }
.gprog__split { font-size: 11px; color: var(--c-text-faint); font-weight: var(--fw-bold); margin: 12px 0 6px; }
.gprog__people { display: flex; flex-direction: column; gap: 2px; }
.gperson { display: flex; align-items: center; gap: 8px; padding: 6px 2px; font-size: 13px; font-weight: var(--fw-bold); color: var(--c-text-sub); }
.gperson.is-done { color: var(--c-brand-strong); }
.gperson svg { width: 16px; height: 16px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.gperson__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gperson__amt { flex-shrink: 0; font-size: 14px; font-weight: var(--fw-black); color: var(--c-ink); }
.gperson__tag { flex-shrink: 0; font-size: 10.5px; font-weight: var(--fw-bold); padding: 2px 8px; border-radius: 999px; background: var(--c-surface-2); color: var(--c-text-sub); }
.gperson.is-done .gperson__tag { background: var(--c-brand-weak); color: var(--c-brand-strong); }

/* システム行（経緯） */
.sysmsg {
  align-self: center; max-width: 90%; text-align: center;
  font-size: 12px; font-weight: var(--fw-medium); color: var(--c-text-sub);
  background: var(--c-surface-2); border-radius: 12px; padding: 6px 14px; margin: 2px 0;
}

.msg { display: flex; flex-direction: column; max-width: 78%; }
.msg--mine { align-self: flex-end; align-items: flex-end; }
.msg--theirs { align-self: flex-start; align-items: flex-start; }
.msg__name { font-size: 11px; color: var(--c-text-sub); font-weight: var(--fw-bold); margin: 0 4px 3px; }
.msg__bubble {
  padding: 10px 14px; border-radius: var(--r-lg); font-size: 14px; line-height: 1.5;
  font-weight: var(--fw-medium); white-space: pre-wrap; word-break: break-word;
}
.msg--mine .msg__bubble { background: var(--c-brand); color: #fff; border-bottom-right-radius: 6px; }
.msg--theirs .msg__bubble { background: var(--c-surface); color: var(--c-ink); border-bottom-left-radius: 6px; box-shadow: var(--shadow-card); }
.msg__read { font-size: 10px; color: var(--c-text-faint); font-weight: var(--fw-bold); margin: 3px 4px 0; }

.thread__approve { padding: 10px var(--pad); background: var(--c-brand-weak); border-top: 1px solid var(--c-line); }
.thread__approve-text { margin: 0 0 8px; font-size: 12px; font-weight: var(--fw-bold); color: var(--c-brand-strong, var(--c-brand)); }
.thread__approve-btns { display: flex; gap: 8px; }
.thread__approve-ok, .thread__approve-ng { flex: 1; padding: 11px; border-radius: var(--r-md); font-size: 14px; font-weight: var(--fw-bold); border: none; }
.thread__approve-ok { background: var(--c-brand); color: #fff; }
.thread__approve-ng { background: var(--c-surface); color: var(--c-text-sub); border: 1px solid var(--c-line-bold); }
.thread__approve-ok:disabled, .thread__approve-ng:disabled { opacity: 0.5; }

/* 返信の下書き。既存のクイック返信と同じ面に置く */
/* 「指定する」を選ぶと中身が増えて、入力欄が画面の下へ押し出されていた。
   #app が overflow:hidden なので、そのままだと下まで見られない。
   高さの上限を決めて、あふれる分はこの枠の中でスクロールさせる。 */
.rh { background: var(--c-surface); border-top: 1px solid var(--c-line); display: flex; flex-direction: column; min-height: 0; max-height: 68%; }
.rh__toggle { flex-shrink: 0; width: 100%; padding: 10px var(--pad); background: none; border: 0; color: var(--c-brand); font-size: 13px; font-weight: var(--fw-bold); text-align: left; cursor: pointer; }
.rh__body { padding: 0 var(--pad) 12px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.rh__note { margin: 0 0 10px; font-size: 12px; color: var(--c-text-sub); line-height: 1.6; }
.rh__label { margin: 10px 0 6px; font-size: 12px; font-weight: var(--fw-bold); color: var(--c-text-sub); }
.rh__row { display: flex; flex-wrap: wrap; gap: 6px; }
.rh__chip { padding: 8px 12px; min-height: 36px; border: 1px solid var(--c-line-bold); border-radius: 999px; background: var(--c-surface); color: var(--c-text-sub); font-size: 12px; font-weight: var(--fw-bold); cursor: pointer; }
.rh__chip.is-on { border-color: var(--c-brand); background: var(--c-brand-weak); color: var(--c-brand); }
.rh__chip.is-ng { border-color: var(--c-line-strong); background: var(--c-surface-2); color: var(--c-text-faint); text-decoration: line-through; }
.rh__chip:active { transform: scale(0.96); }
.rh__date { width: 100%; padding: 10px 12px; border: 1px solid var(--c-line-bold); border-radius: 10px; background: var(--c-surface-2); box-sizing: border-box; }
.rh__warn { margin: 10px 0 0; font-size: 12px; color: var(--c-danger); line-height: 1.6; }
.rh__sug { display: block; width: 100%; margin-top: 8px; padding: 10px 12px; border: 1px solid var(--c-line-bold); border-radius: 12px; background: var(--c-surface); text-align: left; cursor: pointer; }
.rh__sug:active { background: var(--c-surface-2); }
.rh__sug-label { display: block; font-size: 11px; font-weight: var(--fw-bold); color: var(--c-brand); margin-bottom: 4px; }
.rh__sug-text { display: block; font-size: 13px; color: var(--c-ink); line-height: 1.6; }
.thread__quick { flex-shrink: 0; display: flex; gap: 8px; overflow-x: auto; padding: 8px var(--pad); background: var(--c-surface); border-top: 1px solid var(--c-line); }
.quick-chip {
  flex-shrink: 0; background: var(--c-brand-weak); color: var(--c-brand);
  border: 1px solid var(--c-brand-tint); border-radius: var(--r-pill);
  padding: 7px 14px; font-size: 13px; font-weight: var(--fw-bold); cursor: pointer; white-space: nowrap;
}
.quick-chip:active { transform: scale(0.96); }
.quick-chip:disabled { opacity: 0.5; }

.thread__compose {
  flex-shrink: 0;
  display: flex; align-items: flex-end; gap: 8px;
  padding: 10px var(--pad) calc(10px + env(safe-area-inset-bottom, 0));
  background: var(--c-surface);
}
.thread__input {
  flex: 1; box-sizing: border-box; resize: none; max-height: 120px;
  background: var(--c-surface-2); border: 1px solid var(--c-line-strong);
  border-radius: var(--r-lg); padding: 10px 14px; font-size: 16px; /* 16px未満にするとiOSで入力時に画面が拡大する */ font-family: inherit;
  color: var(--c-ink); outline: none;
}
.thread__input:focus { border-color: var(--c-brand); }
.thread__send {
  flex-shrink: 0; width: 42px; height: 42px; border-radius: 50%; border: none;
  background: var(--c-brand); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer;
}
.thread__send:disabled { opacity: 0.4; }
.thread__send svg { width: 20px; height: 20px; }

/* 🌟 AIに相談するまとまり。ここには指定が1つも無く、ボタンが
   ただの黒い文字（高さ24px）で、見出しと見分けがつかなかった。 */
.rh__ai {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--c-line);
}
.rh__ai-btn { min-height: 48px; padding: 12px 16px; font-size: 15px; }
.rh__ai-icon { width: 18px; height: 18px; flex-shrink: 0; }
.rh__ai-note {
  margin: 8px 0 0;
  font-size: 11.5px; line-height: 1.6; color: var(--c-text-faint);
  text-align: center;
}
.rh__ai-summary {
  margin: 12px 0 0;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--c-brand-weak);
  color: var(--c-brand-strong);
  font-size: 12.5px; line-height: 1.65;
}
.rh__ai-issue {
  display: block;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--c-line-bold);
  border-radius: var(--r-sm);
  background: var(--c-surface);
}
.rh__ai-issue-title { font-size: 12.5px; font-weight: var(--fw-bold); color: var(--c-ink); }
.rh__ai-guess {
  margin-left: 6px; padding: 1px 7px;
  border-radius: var(--r-pill);
  background: var(--c-surface-2); color: var(--c-text-sub);
  font-size: 10px; font-weight: var(--fw-bold); white-space: nowrap;
}
.rh__ai-issue-detail {
  display: block; margin-top: 4px;
  font-size: 12px; line-height: 1.6; color: var(--c-text-sub);
}
.rh__ai-missing {
  margin: 6px 0 0; padding-left: 14px;
  position: relative;
  font-size: 12px; line-height: 1.6; color: var(--c-text-sub);
}
.rh__ai-missing::before {
  content: ''; position: absolute; left: 4px; top: 8px;
  width: 4px; height: 4px; border-radius: 50%; background: var(--c-line-strong);
}
.rh__sug--ai { border-color: var(--c-brand-tint); background: var(--c-brand-weak); }
.rh__sug--ai .rh__sug-label { color: var(--c-brand-strong); }
</style>
