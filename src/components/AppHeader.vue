<template>
  <header class="topbar">
    <div class="topbar__left">
      <button class="topbar__avatar" data-tour="avatar" @click="navigate('/mypage')" aria-label="マイページ">
        <UserAvatar :name="userName" :photo="userPhoto" :size="36" />
      </button>
      <button class="topbar__pending" data-tour="pending" @click="navigate('/approvals')" aria-label="承認待ち">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
        </svg>
        <span v-if="pendingCount > 0" class="topbar__pending-badge">{{ pendingCount > 99 ? '99+' : pendingCount }}</span>
      </button>
      <button class="topbar__chat" data-tour="chat" @click="navigate('/chats')" aria-label="相談">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 11.5a8.4 8.4 0 0 1-11.9 7.6L3 21l1.9-6.1A8.4 8.4 0 1 1 21 11.5z"/>
        </svg>
        <span v-if="chatUnread > 0" class="topbar__chat-badge">{{ chatUnread > 99 ? '99+' : chatUnread }}</span>
      </button>
    </div>

    <h1 class="topbar__brand"><button type="button" class="topbar__brand-btn" @click="navigate('/')">Settlo</button></h1>

    <div class="topbar__right">
      <NotificationIcon ref="notifRef" />
      <button class="topbar__assist" :class="{ 'is-open': showAssistant, 'is-calling': callAttention }" data-tour="assist" @click="showAssistant = !showAssistant" aria-label="お支払いアシスタント">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M8 3h8"/>
          <circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none"/>
        </svg>
        <span v-if="guideActions.length > 0" class="topbar__assist-badge">{{ guideActions.length > 99 ? '99+' : guideActions.length }}</span>
      </button>
      <!-- お試しの人に、最初の入口をはっきり見せる -->
      <span v-if="callAttention" class="topbar__here" aria-hidden="true">初めての方はここから</span>
    </div>
  </header>

  <!-- お支払いアシスタント：ヘッダーのアイコンから開閉。全ページで開ける。 -->
  <Teleport to="body">
    <transition name="assist">
      <div v-if="showAssistant" class="assist-layer" @click.self="showAssistant = false">
        <div class="assist-panel" :class="{ 'has-tabs': isGuest }">
          <button class="assist-panel__close" @click="showAssistant = false" aria-label="閉じる">×</button>

          <!-- お試しの人は「触ってみる」と「アシスタント」を行き来できる -->
          <div v-if="isGuest" class="seg assist-tabs" role="tablist">
            <button type="button" class="seg__item assist-tab" :class="{ 'is-active': panelTab === 'try' }" role="tab" :aria-selected="panelTab === 'try'" @click="panelTab = 'try'">
              初めての方へ
              <span v-if="trailLeft > 0" class="assist-tab__count">{{ GUEST_TRAIL.length - trailLeft }}/{{ GUEST_TRAIL.length }}</span>
            </button>
            <button type="button" class="seg__item assist-tab" :class="{ 'is-active': panelTab === 'guide' }" role="tab" :aria-selected="panelTab === 'guide'" @click="panelTab = 'guide'">
              アシスタント
              <span v-if="guideActions.length" class="assist-tab__count">{{ guideActions.length }}</span>
            </button>
          </div>

          <GuestTryCard v-show="!isGuest || panelTab === 'try'" @start="showAssistant = false" @skip="onSkipTrail" />
          <ActionGuide v-show="!isGuest || panelTab === 'guide'" :actions="guideActions" @navigate="showAssistant = false" />
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import NotificationIcon from './NotificationIcon.vue';
import ActionGuide from './ActionGuide.vue';
import GuestTryCard from './GuestTryCard.vue';
import UserAvatar from './UserAvatar.vue';
import { useGuideActions } from '../composables/useGuideActions';
import { auth, db } from "../firebase";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot, collection, query, where } from "firebase/firestore";
import { GUEST_TRAIL, normalizeDone } from '@/lib/guestTrail.js';
import { TRAIL_KEY, TRAIL_HIDDEN_KEY } from '@/lib/guestGuide.js';
import { TRAIL_DONE_EVENT, OPEN_ASSISTANT_EVENT, TOUR_STATE_EVENT } from '@/lib/trailProgressSignal.js';

const router = useRouter();
const route = useRoute();
const notifRef = ref(null);
const userName = ref("");
const userPhoto = ref("");
const chatUnread = ref(0); // チャットの合計未読件数
const pendingCount = ref(0); // 承認待ち（自分が承認する側）の件数

// お支払いアシスタント（全ページ共通・アイコンから開閉）
const { actions: guideActions } = useGuideActions();
const showAssistant = ref(false);

// 🌟 お試しで入った人に、最初に押す場所を分からせる。
//    「触ってみる」はアシスタントの中にあるので、ここを光らせておく。
//    ひと通り済んだら、ふつうのアイコンに戻す。
const isGuest = ref(false);
const trailLeft = ref(0);
const readTrail = () => {
  try {
    const raw = localStorage.getItem(TRAIL_KEY);
    trailLeft.value = GUEST_TRAIL.length - normalizeDone(raw ? JSON.parse(raw) : []).length;
  } catch (e) { trailLeft.value = GUEST_TRAIL.length; }
};
const trailSkipped = ref(false);
const readSkipped = () => {
  try { trailSkipped.value = JSON.parse(localStorage.getItem(TRAIL_HIDDEN_KEY) || 'false') === true; } catch (e) { trailSkipped.value = false; }
};
const tourActive = ref(false); // 案内が動いている間は引っ込める（光るボタンと重なるため）
const callAttention = computed(() =>
  isGuest.value && trailLeft.value > 0 && !trailSkipped.value && !showAssistant.value && !tourActive.value);

// パネルの中でどちらを見せるか。お試しが残っていれば「触ってみる」から。
const panelTab = ref('try');
const onSkipTrail = () => { trailSkipped.value = true; panelTab.value = 'guide'; };
// ページを移動したらパネルは自動で閉じる
watch(() => route.fullPath, () => { showAssistant.value = false; });
watch(showAssistant, (open) => {
  if (!open) return;
  readTrail();
  readSkipped();
  // 残っていて、まだやめていないなら「触ってみる」を開く
  panelTab.value = (trailLeft.value > 0 && !trailSkipped.value) ? 'try' : 'guide';
});

const navigate = (path) => { router.push(path); };

const onTrailDone = () => readTrail();
// 案内をやり切ったあと、次の手順を出すために開き直す
const onOpenAssistant = () => { readTrail(); showAssistant.value = true; };
const onTourState = (e) => { tourActive.value = !!(e && e.detail && e.detail.active); };

onMounted(() => {
  readTrail();
  readSkipped();
  window.addEventListener(TRAIL_DONE_EVENT, onTrailDone);
  window.addEventListener(OPEN_ASSISTANT_EVENT, onOpenAssistant);
  window.addEventListener(TOUR_STATE_EVENT, onTourState);
  onAuthStateChanged(auth, (user) => {
    isGuest.value = user?.isAnonymous === true;
    if (user) {
      const userDocRef = doc(db, "users", user.uid);
      onSnapshot(userDocRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          userName.value = data.name || user.displayName || "";
          userPhoto.value = data.photo || user.photoURL || "";
        }
      });
      // チャットの合計未読件数を購読
      const tq = query(collection(db, "threads"), where("participants", "array-contains", user.uid));
      onSnapshot(tq, (snap) => {
        let n = 0;
        snap.docs.forEach((d) => {
          const t = d.data();
          if ((t.hiddenBy || []).includes(user.uid)) return; // 片付け済み＝一覧に無いので数えない
          n += (t.unread && t.unread[user.uid]) || 0;
        });
        chatUnread.value = n;
      }, () => {});
      // 承認待ち（自分が受け取る側で、相手が「支払った」と申請中＝自分の承認待ち）
      const pq = query(collection(db, "transactions"), where("paidToId", "==", user.uid));
      onSnapshot(pq, (snap) => {
        pendingCount.value = snap.docs.filter((d) => d.data().status === "awaiting_approval").length;
      }, () => {});
    }
  });
});

onUnmounted(() => {
  window.removeEventListener(TRAIL_DONE_EVENT, onTrailDone);
  window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpenAssistant);
  window.removeEventListener(TOUR_STATE_EVENT, onTourState);
});
</script>

<style scoped>
.topbar {
  /* 🌟 誤ってダブルタップしたときに画面が拡大されるのを止める。
     manipulation は「指でのスクロールとピンチでの拡大は残し、ダブルタップの拡大だけ切る」指定。
     見えにくい人が2本指で広げる操作は残るので、拡大手段は失われない。 */
  touch-action: manipulation;
  position: sticky;
  top: 0;
  z-index: 1000;
  height: var(--header-h);
  display: flex;                     /* 左＝アバター＋ロゴ / 右＝アイコン群 を両端に */
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  background: var(--c-surface);
  border-bottom: 1px solid var(--c-line);
}

.topbar__left {
  display: flex;
  align-items: center;
  gap: 0;
  min-width: 0;
}

/* 指で押す面は44px以上（見えている丸は36pxのまま） */
.topbar__avatar {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.12s ease;
}
.topbar__avatar:active { transform: scale(0.92); }

.topbar__brand {
  /* ロゴは画面中央に固定（左＝アバター＋承認待ち＋チャット / 右＝お知らせ＋アシスタント）。 */
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  font-size: 20px;
  font-weight: var(--fw-black);
  letter-spacing: 0.02em;
  color: var(--c-brand-strong);
  white-space: nowrap;
}
/* 見た目は見出しのまま、押せるボタンにする */
.topbar__brand-btn { display: block; padding: 0; font: inherit; letter-spacing: inherit; }

.topbar__right {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0;
}

/* 押す面は44px以上。見えている丸（押した時の反応・開いている時の強調）は
   ::before が34pxで描くので、アイコンの見た目は今までと変わらない。 */
.topbar__chat, .topbar__pending, .topbar__assist {
  width: 44px; height: 44px;
  display: flex; align-items: center; justify-content: center;
  color: var(--c-text-sub);
  background: none; border: none;
  position: relative;
}
.topbar__chat::before, .topbar__pending::before, .topbar__assist::before {
  content: '';
  position: absolute; left: 50%; top: 50%;
  width: 34px; height: 34px; margin: -17px 0 0 -17px;
  border-radius: 50%;
}
.topbar__chat svg, .topbar__pending svg, .topbar__assist svg { position: relative; z-index: 1; }
.topbar__chat:active, .topbar__pending:active, .topbar__assist:active { transform: scale(0.94); }
.topbar__chat:active::before, .topbar__pending:active::before, .topbar__assist:active::before { background: var(--c-surface-2); }
.topbar__chat-badge, .topbar__pending-badge, .topbar__assist-badge {
  position: absolute; top: 5px; right: 5px; z-index: 2;
  min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px;
  background: var(--c-danger); color: #fff; font-size: 10px; font-weight: var(--fw-black);
  display: flex; align-items: center; justify-content: center; box-sizing: border-box;
}
.topbar__pending-badge { background: var(--c-pay-strong); }
.topbar__assist-badge { background: var(--c-brand); }
/* 開いている間はアイコンをブランド色で強調 */
.topbar__assist.is-open { color: var(--c-brand-strong); }
.topbar__assist.is-open::before { background: var(--c-brand-weak); }

/* お支払いアシスタントの開閉パネル（body直下・全ページ共通） */
.assist-layer {
  position: fixed;
  /* 🌟 広い画面では端末の枠より外（台紙の上）へ出さない。
     中のパネルは right:12px で位置を決めているので、この層を枠幅にすれば一緒に収まる。 */
  left: 50%;
  transform: translateX(-50%);
  width: min(100%, var(--app-max));
  /* 上下も台紙のぶんずらす。ずらさないとヘッダーに重なり、枠の下にも出る。 */
  top: calc(var(--header-h) + var(--frame-inset-y));
  bottom: var(--frame-inset-y);
  z-index: 1200;
  background: rgba(15, 23, 42, 0.14);
}
.assist-panel {
  position: absolute;
  /* 右端をヘッダーのアイコン列（右12px）にそろえる。ここだけ8pxだと4px外へ出る */
  top: 6px; right: 12px;
  width: min(360px, calc(100vw - 16px));
  max-height: calc(100vh - var(--header-h) - 16px);
  overflow-y: auto;
}
/* パネル内のカードは自前で余白を持たせる（ホーム時のmarginを打ち消す） */
.assist-panel :deep(.guide) { margin: 0; }
.assist-panel :deep(.try) { margin: 0; }
.assist-panel__close {
  position: absolute;
  top: 6px; right: 8px;
  width: 30px; height: 30px;
  z-index: 1;
  display: flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%;
  background: var(--c-surface-2); color: var(--c-text-sub);
  font-size: 20px; line-height: 1;
}
.assist-panel__close:active { transform: scale(0.9); }
/* タブがある画面では、×をタブの高さの真ん中にそろえる */
.assist-panel.has-tabs .assist-panel__close { top: 11px; }

.assist-enter-active, .assist-leave-active { transition: opacity 0.16s ease; }
.assist-leave-active, .assist-leave-to { pointer-events: none; }
.assist-enter-from, .assist-leave-to { opacity: 0; }
.assist-enter-active .assist-panel, .assist-leave-active .assist-panel { transition: transform 0.16s ease; }
.assist-enter-from .assist-panel, .assist-leave-to .assist-panel { transform: translateY(-8px); }
@media (max-width: 379px) {
  .topbar__brand {
    position: static;
    transform: none;
    margin: 0 auto;
  }
}

/* 🌟 お試しの人に、最初に押す場所を見せる。ひと通り済んだら止まる。 */
.topbar__assist.is-calling {
  color: var(--c-brand);
  box-shadow: 0 0 0 0 rgba(5, 150, 105, 0.55);
  animation: assist-pulse 1.8s ease-out infinite;
  border-radius: 50%;
}
@keyframes assist-pulse {
  0% { box-shadow: 0 0 0 0 rgba(5, 150, 105, 0.5); }
  70% { box-shadow: 0 0 0 11px rgba(5, 150, 105, 0); }
  100% { box-shadow: 0 0 0 0 rgba(5, 150, 105, 0); }
}
.topbar__right { position: relative; }
.topbar__here {
  position: absolute; top: calc(100% + 2px); right: 0;
  padding: 2px 8px; border-radius: 999px;
  background: var(--c-brand); color: #fff;
  font-size: 10px; font-weight: var(--fw-bold); white-space: nowrap;
  pointer-events: none;
}
.topbar__here::before {
  content: ''; position: absolute; top: -4px; right: 13px;
  border-left: 4px solid transparent; border-right: 4px solid transparent;
  border-bottom: 4px solid var(--c-brand);
}
@media (prefers-reduced-motion: reduce) { .topbar__assist.is-calling { animation: none; box-shadow: 0 0 0 3px rgba(5, 150, 105, 0.35); } }

/* パネルの中の切り替え。見た目は共通の .seg に合わせ、
   指で押せる大きさ（44px）と件数の丸だけ足す。 */
/* 右上の × と重ならないように、その分だけ空ける（押し間違いで閉じてしまうため） */
.assist-tabs { margin: 0 44px 10px 0; }
.assist-tab {
  min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  cursor: pointer;
}
.assist-tab__count {
  padding: 1px 7px; border-radius: var(--r-pill);
  background: var(--c-brand-weak); color: var(--c-brand-strong);
  font-size: 10.5px; font-variant-numeric: tabular-nums;
}
.assist-tab.is-active .assist-tab__count { background: var(--c-brand); color: #fff; }
.assist-tab:focus-visible { outline: 2px solid var(--c-brand); outline-offset: 2px; }
</style>
