<template>
    <div class="combined-container">
      <PageHeader title="精算する内容を選ぶ" />
  
      <main class="content">
        <p v-if="loadState === 'loading'" class="state-text">読み込み中…</p>
        <p v-else-if="loadState === 'failed'" class="state-text" role="alert">支払いを読み込めていません。通信できているか確かめて、画面を開き直してください。</p>
        <template v-else>
        <div class="final-card" :class="netBalance >= 0 ? 'receive-bg' : 'pay-bg'">
          <p class="label">{{ netBalance >= 0 ? 'あなたへの未払い（受け取る）' : 'あなたの未払い（支払う）' }}</p>
          <h2 class="amount">¥{{ Math.abs(netBalance).toLocaleString() }}</h2>
          <p v-if="pendingTotal > 0" class="pending-line">うち ¥{{ pendingTotal.toLocaleString() }} は承認待ち（確定前）</p>

          <div class="settle-route">
            <UserAvatar class="avatar-me" :name="myName" :photo="myPhoto" :size="50" />
            <span class="route-arrow">{{ netBalance >= 0 ? '←' : '→' }}</span>
            <UserAvatar class="avatar-friend" :name="friendName" :photo="friendPhoto" :size="50" />
          </div>
        </div>
  
        <section class="breakdown-section">
          <div class="section-header">
            <h3 class="section-sub">今回済ませる分</h3>
            <button v-if="filterType !== 'all'" class="reset-filter-btn" @click="filterType = 'all'">すべて表示</button>
          </div>
          
          <div class="comparison-row">
            <div class="comp-box blue-border" :class="{ 'active-box': filterType === 'waiting' }" @click="filterType = 'waiting'">
              <span>受け取る分</span>
              <strong>¥{{ waitingTotal.toLocaleString() }}</strong>
            </div>
            <div class="comp-operator">ー</div>
            <div class="comp-box orange-border" :class="{ 'active-box': filterType === 'pay' }" @click="filterType = 'pay'">
              <span>支払う分</span>
              <strong>¥{{ unpaidTotal.toLocaleString() }}</strong>
            </div>
          </div>
          <p class="selection-guide">支払いだけ、受け取りだけでも進められます。先に済ませたい明細を残してください。</p>
  
          <div class="event-history">
            <p class="history-label">−で今回は外す／＋で戻す（枠をタップすると詳細）</p>
            <div
              v-for="item in displayedEvents"
              :key="item.id"
              class="history-item"
              :class="{ 'excluded-item': !item.included && !item.pending, 'pending-item': item.pending }"
              @click="openDetailOverlay(item)"
            >
              <!-- 承認待ちの分はもう申請済み＝今回の精算には入れられない（二重申請を防ぐ） -->
              <span v-if="item.pending" class="pending-mark">申請中</span>
              <button v-else class="toggle-btn" @click.stop="toggleInclude(item)" :aria-label="item.included ? '除外' : '追加'">
                <svg v-if="item.included" viewBox="0 0 24 24"><path d="M6 12h12"/></svg>
                <svg v-else viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg>
              </button>
              <div class="item-info">
                <span class="badge" :class="item.type">{{ item.type === 'waiting' ? '受' : '払' }}</span>
                <span class="name">
                  {{ item.eventName }}
                  <small v-if="item.note" class="item-note">{{ item.note }}</small>
                </span>
              </div>
              <span class="price">¥{{ item.amount.toLocaleString() }}</span>
            </div>
          </div>
        </section>
  
        <footer class="footer-actions">
          <!-- 承認待ちの分は相手の返事待ち＝ここからもう一度は申請できない -->
          <div v-if="pendingTotal > 0" class="pending-box">
            <p class="pending-text">¥{{ pendingTotal.toLocaleString() }} は精算を申請済みです。相手が承認すると完了します。</p>
            <button class="pending-link" @click="$router.push('/approvals')">承認待ちを見る</button>
          </div>

          <template v-if="hasIncluded">
            <button v-if="settleNet >= 0" class="main-btn blue-btn" data-tour="settle-go" @click="goToActionPage('remind')">
              ¥{{ Math.abs(settleNet).toLocaleString() }} の受け取りへ
            </button>
            <button v-else class="main-btn orange-btn" data-tour="settle-go" @click="goToActionPage('pay')">
              ¥{{ Math.abs(settleNet).toLocaleString() }} の支払いへ
            </button>
          </template>
          <button v-else-if="pendingTotal === 0" class="main-btn orange-btn" disabled>
            先に済ませたい分を選ぶ
          </button>
        </footer>
        </template>
      </main>
  
      <Teleport to="body">
        <div v-if="selectedItem" class="overlay" @click.self="selectedItem = null">
          <div class="overlay-content">
            <button class="close-overlay" @click="selectedItem = null" aria-label="閉じる">×</button>
            <PaymentReceipt :item="selectedItem" />
            <button class="main-btn close-btn" @click="selectedItem = null">閉じる</button>
          </div>
        </div>
      </Teleport>
    </div>
  </template>
  
  <script setup>
  import { ref, computed, onMounted } from 'vue';
  import { useRoute, useRouter } from 'vue-router';
  import { auth, db } from '@/firebase'; // firebase のインポートを追加
  import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore'; // Firestore 用
  import PaymentReceipt from '../components/PaymentReceipt.vue'; // 🌟 コンポーネントをインポート
  import PageHeader from '../components/PageHeader.vue';
  import UserAvatar from '../components/UserAvatar.vue';
  import { showToast } from '@/lib/toast';
  import { isUnknownEmpty } from '@/lib/failureReason';
  import { collapsePendingBatches, PENDING_STATUS } from '@/lib/balance';
  import { batchBreakdownText } from '@/lib/format';
  import { isEventSettlementReserved } from '@/lib/eventSettlementGuard';
  
  const route = useRoute();
  const router = useRouter();

  // 🌟 アイコン保持用の変数
const myPhoto = ref("");
const friendPhoto = ref("");
// 写真が無いときは名前の頭文字で描くので、名前も持っておく
const myName = ref("");
const friendName = ref(String(route.params.name || ""));

// 読み込めていないのに「¥0」と出さない
const loadState = ref('loading'); // 'loading' / 'failed' / 'ready'
onMounted(async () => {
  try {
    await loadPayments();
    loadState.value = 'ready';
  } catch (error) {
    console.error('精算する支払いを読み込めませんでした:', error);
    loadState.value = 'failed';
  }
});

const loadPayments = async () => {
  const myUid = auth.currentUser?.uid;
  // 🌟 route.params.uid が正しいかチェック
  const friendUid = route.query.uid;

  if (myUid) {
    // 1. 自分のデータを取得
    const myDoc = await getDoc(doc(db, "users", myUid));
    if (myDoc.exists()) {
      myPhoto.value = myDoc.data().photo || myDoc.data().photoURL || "";
      myName.value = myDoc.data().name || "";
    }

    // 2. 相手（中橋梨心さん）のデータを「users」から直接取る
    if (friendUid) {
      const friendDoc = await getDoc(doc(db, "users", friendUid));
      if (friendDoc.exists()) {
        const data = friendDoc.data();
        // ここで確実に代入
        friendPhoto.value = data.photo || data.photoURL || "";
        friendName.value = data.name || friendName.value;
      } else {
        console.error("❌ 相手のユーザーが見つかりません。UID:", friendUid);
      }
    } else {
      console.error("❌ 相手のUIDがURLパラメータに含まれていません");
    }

    // 🌟 この相手との未決済取引を実データから集計してリスト化（複合インデックス回避）
    if (friendUid) {
      const list = [];
      const toRow = (id, t, type) => ({
        id, type,
        eventName: t.itemName || 'イベント代', date: '', name: route.params.name,
        itemName: t.itemName || (type === 'waiting' ? '立て替え' : '支払い'),
        amount: t.amount || 0, itemsDetail: t.itemsDetail || [t.itemName],
        status: t.status || 'unpaid', settlementBatch: t.settlementBatch || null,
        included: true,
      });
      const recvSnap = await getDocs(query(collection(db, "transactions"), where("paidToId", "==", myUid)));
      recvSnap.forEach((d) => {
        const t = d.data();
        if (t.paidById === friendUid && (t.status || 'unpaid') !== 'completed' && !isEventSettlementReserved(t)) list.push(toRow(d.id, t, 'waiting'));
      });
      const paySnap = await getDocs(query(collection(db, "transactions"), where("paidById", "==", myUid)));
      if (isUnknownEmpty(recvSnap) || isUnknownEmpty(paySnap)) throw new Error('通信できていないため、支払いの有無が分からない');
      paySnap.forEach((d) => {
        const t = d.data();
        if (t.paidToId === friendUid && (t.status || 'unpaid') !== 'completed' && !isEventSettlementReserved(t)) list.push(toRow(d.id, t, 'pay'));
      });

      // 🌟 申請済み（承認待ち）の分は、まとめ精算なら実質額で1行にまとめる。
      //    「まとめて」タブ・承認待ち一覧・決済の詳細と同じ数字にし、
      //    さらに今回の精算対象から外して二重申請を防ぐ。
      allEvents.value = collapsePendingBatches(list).map((e) => {
        const pending = e.status === PENDING_STATUS;
        return {
          ...e,
          pending,
          included: !pending,
          eventName: e.isBatchRow ? `まとめ精算・対象${e.settlementBatch.count || 1}件` : e.eventName,
          note: e.isBatchRow ? batchBreakdownText(e.settlementBatch, myUid) : '',
        };
      });
    }
  }
};
  
  // 🌟 実データを onMounted で投入する（初期は空）
  const allEvents = ref([]);
  
  // 🌟 表示の合算。承認待ち（申請済み）の分は今回の対象外だが、貸し借りとしては残っているので
  //    差し引きには入れる＝「まとめて」タブと同じ金額になる。
  const sum = (arr) => arr.reduce((s, e) => s + (e.amount || 0), 0);
  const shown = (type) => allEvents.value.filter(e => e.type === type && (e.included || e.pending));
  const waitingTotal = computed(() => sum(shown('waiting')));
  const unpaidTotal = computed(() => sum(shown('pay')));
  const netBalance = computed(() => waitingTotal.value - unpaidTotal.value);
  // 承認待ちの合計（相手の返事待ちで、まだ確定していない額）
  const pendingTotal = computed(() => sum(allEvents.value.filter(e => e.pending)));

  // 🌟 今回の精算で実際に動かす金額（承認待ちは含めない＝二重申請しない）
  const settleWaiting = computed(() => sum(allEvents.value.filter(e => e.type === 'waiting' && e.included)));
  const settlePay = computed(() => sum(allEvents.value.filter(e => e.type === 'pay' && e.included)));
  const settleNet = computed(() => settleWaiting.value - settlePay.value);
  // 精算対象（含める取引）が1件でもあるか。無ければ精算ボタンを出さない
  const hasIncluded = computed(() => allEvents.value.some(e => e.included));
  
  // 🌟 絞り込み機能
  const filterType = ref('all'); // 'all', 'waiting', 'pay'
  const displayedEvents = computed(() => {
    if (filterType.value === 'all') return allEvents.value;
    return allEvents.value.filter(e => e.type === filterType.value);
  });
  
  // 🌟 除外/追加 トグル機能（今回の精算に含めるかを切り替えるだけ・いつでも戻せる）
  //    承認待ち（申請済み）の分は相手の返事待ちなので、切り替えの対象にしない。
  const toggleInclude = (item) => {
    if (item.pending) return;
    item.included = !item.included;
  };
  
  // 詳細表示
  const selectedItem = ref(null);
  const openDetailOverlay = (item) => { selectedItem.value = item; };
  
  // 🌟 相殺専用のアクションページへ遷移
  //    除外を反映するため「今回精算する取引ID（included のみ）」を渡す＝表示と実精算を一致させる
  const goToActionPage = (actionType) => {
    const included = allEvents.value.filter(e => e.included);
    const ids = included.map(e => e.id);
    if (ids.length === 0) {
      showToast('精算する取引がありません。除外を見直してください');
      return;
    }
    // 相殺の内訳も渡す（次の画面で「対象3件¥500のうち、2件¥400と相殺→実質¥100」と出すため）
    //   gross＝今回精算する側の合計 / offset＝相殺に使う逆方向の合計
    //   件数（count / counterCount）も渡さないと、精算実行画面のカードだけ件数が抜けてしまう。
    const mainType = actionType === 'remind' ? 'waiting' : 'pay';
    const mainSide = included.filter(e => e.type === mainType);
    const offsetSide = included.filter(e => e.type !== mainType);
    const q = new URLSearchParams({
      type: actionType,
      amount: String(Math.abs(settleNet.value)),
      uid: route.query.uid || '',
      ids: ids.join(','),
      gross: String(sum(mainSide)),
      offset: String(sum(offsetSide)),
      count: String(mainSide.length),
      counterCount: String(offsetSide.length),
    });
    router.push(`/combined-action/${route.params.name}?${q.toString()}`);
  };
  </script>
  
  <style scoped>
  .state-text { padding: 32px 20px; text-align: center; font-size: 14px; line-height: 1.7; color: var(--c-text-sub); }
  .combined-container { background: var(--c-bg); width: 100%; box-sizing: border-box; }
  /* 下部ナビに最後のボタンが隠れないよう、ナビの高さぶん余白を取る */
  .content { padding: 8px var(--pad) calc(var(--nav-h) + 28px); box-sizing: border-box; }

  .final-card { border-radius: var(--r-lg); padding: 26px; color: white; text-align: center; box-shadow: var(--shadow-card); margin-bottom: 22px; transition: all 0.3s; }
  .receive-bg { background: var(--c-receive); }
  .pay-bg { background: var(--c-pay); }
  .amount { font-size: 44px; font-weight: bold; margin: 15px 0; color: inherit; }
  .settle-route { display: flex; align-items: center; justify-content: center; gap: 20px; margin-top: 10px; }
  .route-arrow { font-size: 30px; font-weight: bold; }
  
  .section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .section-sub { font-size: 16px; font-weight: bold; color: var(--c-text); margin: 0; }
  .reset-filter-btn { font-size: 12px; background: var(--c-line-bold); border: none; padding: 4px 10px; border-radius: 12px; cursor: pointer; }
  
  .comparison-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; }
  .comp-box { flex: 1; background: white; padding: 15px; border-radius: 15px; display: flex; flex-direction: column; border-bottom: 4px solid; cursor: pointer; transition: 0.2s; opacity: 0.6; }
  .active-box { opacity: 1; box-shadow: 0 4px 10px rgba(0,0,0,0.1); transform: translateY(-2px); }
  .blue-border { border-color: var(--c-receive); }
  .orange-border { border-color: var(--c-pay); }
  .comp-operator { padding: 0 10px; font-weight: bold; color: var(--c-text-faint); }
  .selection-guide { margin: -4px 2px 14px; color: var(--c-text-sub); font-size: 13px; line-height: 1.6; }
  
  .event-history { background: white; border-radius: 20px; padding: 20px; }
  .history-label { font-size: 12px; color: var(--c-text-faint); margin-bottom: 10px; }
  .history-item { display: flex; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--c-surface-2); cursor: pointer; transition: 0.3s; }
  .excluded-item { opacity: 0.4; text-decoration: line-through; } /* 🌟 除外された項目のスタイル */
  /* 申請済み（承認待ち）＝今回の対象外。取り消し線ではなく「申請中」と明示する */
  .pending-item .price { color: var(--c-text-sub); }
  .pending-mark { flex-shrink: 0; margin-right: 10px; background: var(--c-pay-weak); color: var(--c-pay-strong); font-size: 10px; font-weight: bold; padding: 4px 8px; border-radius: var(--r-pill); }
  .item-note { display: block; font-size: 11px; color: var(--c-text-sub); line-height: 1.4; margin-top: 2px; }
  .pending-line { margin: 6px 0 0; font-size: 12px; font-weight: var(--fw-medium); opacity: 0.95; }
  .pending-box { background: var(--c-surface); border: 1px solid var(--c-line); border-radius: var(--r-md); padding: 14px 16px; margin-top: 20px; }
  .pending-text { font-size: 13px; color: var(--c-text-sub); line-height: 1.6; margin: 0 0 10px; }
  .pending-link { background: var(--c-brand-weak); color: var(--c-brand-strong); border: none; padding: 8px 16px; border-radius: var(--r-pill); font-size: 13px; font-weight: bold; cursor: pointer; }
  
  .toggle-btn { background: var(--c-surface-2); border: none; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; margin-right: 10px; cursor: pointer; flex-shrink: 0; }
  .toggle-btn svg { width: 15px; height: 15px; fill: none; stroke: var(--c-text-sub); stroke-width: 2.2; stroke-linecap: round; }
  .item-info { display: flex; align-items: center; gap: 10px; flex: 1; }
  .badge { font-size: 10px; padding: 2px 6px; border-radius: 4px; color: white; }
  .waiting { background: var(--c-receive); }
  .pay { background: var(--c-pay); }
  .price { font-weight: bold; }
  
  .main-btn { width: 100%; padding: 18px; border-radius: 18px; border: none; font-weight: bold; font-size: 16px; color: white; cursor: pointer; margin-top: 20px; }
  .main-btn:disabled { opacity: 0.45; cursor: default; }
  .blue-btn { background: var(--c-receive); }
  .orange-btn { background: var(--c-pay); }
  .close-btn { background: var(--c-surface-2); color: var(--c-text-sub); }
  
  /* オーバーレイ */
  .overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: var(--c-overlay); display: flex; align-items: flex-end; z-index: 3000;  padding-bottom: var(--frame-inset-y);}
  .overlay-content { background: var(--c-surface-2); width: 100%; max-width: var(--app-max); margin: 0 auto; padding: 30px; border-radius: 30px 30px 0 0; position: relative; }
  .close-overlay { position: absolute; top: -40px; right: 20px; font-size: 30px; border: none; background: none; color: white; }

  /* 🌟 戻るボタンのスタイル追加 */
.detail-header {
  display: flex;  align-items: center;  padding: 10px 15px;  background: white;
}
.back-btn {
  background: none;  border: none;  font-size: 32px;  color: var(--c-text-sub);  cursor: pointer;
}

.spacer {
  display: none; /* spacer は padding-right で代用するため非表示 */
}

/* 大きさと丸めはアバター部品側。ここでは白い縁だけ足す */
.avatar-me, .avatar-friend { border: 3px solid var(--c-surface); }
  </style>
