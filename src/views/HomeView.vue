<template>
  <div class="home">
    <!-- お試しで入った人への道案内。展示で横に付いて説明できないときの代わり -->

    <!-- お支払い状況（ツアーの案内対象） -->
    <section data-tour="home-status">
      <div v-if="summaryError" class="ongoing__empty" role="alert">支払い状況を読み込めていません。通信できているか確かめて、画面を開き直してください。</div>
      <PaymentCarousel v-else :summary="paymentSummary" :overview="paymentOverview" :loading="summaryLoading" />
    </section>

    <section class="ongoing" data-tour="home-events">
      <div class="ongoing__head">
        <h2 class="section-title">進行中のイベント</h2>
        <button class="ongoing__all" @click="$router.push('/event')">すべて見る</button>
      </div>

      <div class="ongoing__list">
        <div v-if="loading" class="ongoing__empty">読み込み中…</div>

        <template v-else>
          <!-- 届いている招待（ベルを開かなくてもここから参加できる） -->
          <InviteCard
            v-for="invite in pendingInvites"
            :key="invite.id"
            :invite="invite"
            @handled="onInviteHandled"
          />

          <div v-if="eventsFailed" class="ongoing__empty" role="alert">イベントを読み込めていません。通信できているか確かめて、画面を開き直してください。</div>
          <div v-else-if="ongoingEvents.length === 0 && pendingInvites.length === 0" class="ongoing__empty">
            <p class="ongoing__empty-text">進行中のイベントはありません</p>
            <div class="empty-actions">
              <button class="btn-brand" @click="router.push('/make-event')">イベントを作成する</button>
              <button class="btn-outline" @click="router.push('/make-event?join=1')">コードで参加する</button>
            </div>
          </div>

          <div class="ev" v-for="event in ongoingEvents" :key="event.id" @click="goToEventDetail(event.id)">
            <span class="ev__tag">{{ event.tag }}</span>
            <div class="ev__info">
              <h3 class="ev__name">{{ event.name }}</h3>
              <div class="ev__members">
                <UserAvatar
                  v-for="(m, index) in (event.members || [])"
                  :key="index"
                  class="ev__circle"
                  :style="{ zIndex: 5 - index }"
                  :name="m.name"
                  :photo="m.photo"
                  :size="26"
                />
                <div v-if="(event.participants || []).length > 4" class="ev__more">
                  +{{ (event.participants || []).length - 4 }}
                </div>
              </div>
            </div>
            <div class="ev__amount">
              <span class="ev__amount-label">合計金額</span>
              <span class="ev__amount-value tnum">{{ event.amount }}</span>
            </div>
          </div>
        </template>
      </div>
    </section>

    <Teleport to="body">
      <transition name="fade">
        <div v-if="selectedEvent" class="modal-overlay" @click.self="selectedEvent = null">
          <div class="detail-modal">
            <div class="modal-header">
              <span class="modal-tag">{{ selectedEvent.tag }}</span>
              <button class="close-btn" @click="selectedEvent = null">×</button>
            </div>

            <h2 class="modal-title">{{ selectedEvent.name }}</h2>

            <div class="modal-section">
              <label>メモ（目的・ルール）</label>
              <div class="modal-text">{{ selectedEvent.memo || 'メモはありません' }}</div>
            </div>

            <div class="modal-section">
              <label>招待コード</label>
              <div class="modal-code-box">
                <span class="modal-code">{{ selectedEvent.invitationCode }}</span>
                <button class="modal-copy-btn" @click="copyCode(selectedEvent.invitationCode)">コピー</button>
              </div>
            </div>

            <div class="modal-footer">
              <button class="go-detail-btn" @click="goToEventDetail(selectedEvent.id)">
                このイベントの詳細・精算へ進む
              </button>
              <button class="delete-btn" @click="deleteEvent(selectedEvent.id)">
                このイベントを削除する
              </button>
              <button class="cancel-btn" @click="selectedEvent = null">閉じる</button>
            </div>
          </div>
        </div>
      </transition>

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
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, reactive } from 'vue';
import { useRouter } from 'vue-router';
import { db, auth } from '@/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, query, where, onSnapshot, getDoc, doc, deleteDoc, updateDoc, addDoc, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { buildPaymentOverview } from '@/lib/paymentOverview.js';
import { ongoingEventsOf } from '@/lib/eventMembership';
import { unknownEmptyWatcher } from '@/lib/failureReason';
import PaymentCarousel from '@/components/PaymentCarousel.vue';
import BaseModal from '@/components/BaseModal.vue'; // 🌟 Eventブランチの統一モーダル
import InviteCard from '@/components/InviteCard.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { subscribePendingInvites } from '@/lib/invite';
import { getMyName } from '@/lib/userName';

const router = useRouter();
const ongoingEvents = ref([]);
const selectedEvent = ref(null);
const loading = ref(true);
const eventsFailed = ref(false); // 読み込めていないのに「ありません」と出さない

// 届いている招待（未読の event_invite）。参加済みのイベントぶんは出さない。
const invites = ref([]);
const handledInviteIds = ref([]);
const pendingInvites = computed(() => {
  const joined = new Set(ongoingEvents.value.map(e => e.id));
  return invites.value.filter(n => !handledInviteIds.value.includes(n.id) && !joined.has(n.eventId));
});
const onInviteHandled = (id) => {
  handledInviteIds.value = [...handledInviteIds.value, id];
};

const openDetail = (event) => {
  selectedEvent.value = event;
};

// 🌟 モーダル状態管理 (Eventブランチの機能)
const modalState = reactive({
  show: false, type: 'info', title: '', message: '',
  showCancel: false, confirmText: 'OK', cancelText: 'キャンセル', onConfirm: null,
  withReason: false, reasonPlaceholder: ''
});
const showModal = (options) => {
  Object.assign(modalState, { showCancel: false, confirmText: 'OK', cancelText: 'キャンセル', onConfirm: null, withReason: false, reasonPlaceholder: '', ...options, show: true });
};
const handleConfirmModal = (reason) => {
  if (modalState.onConfirm) modalState.onConfirm(reason);
  modalState.show = false;
};

const summaryUid = ref('');
const receivingTransactions = ref([]);
const payingTransactions = ref([]);
const receiveReady = ref(false);
const payReady = ref(false);
const summaryFailed = ref({}); // 受け取る側・支払う側のどちらかでも読めていなければ、金額を出さない
const summaryError = computed(() => Object.values(summaryFailed.value).some(Boolean));
const summaryLoading = computed(() => !receiveReady.value || !payReady.value);
const paymentOverview = computed(() => buildPaymentOverview(
  [...receivingTransactions.value, ...payingTransactions.value], summaryUid.value,
));
const paymentSummary = computed(() => {
  const named = (items) => items.map(item => ({ ...item, name: userCache[item.opponentUid]?.name || '名前を確認中' }));
  return {
    receivableList: named(paymentOverview.value.receive.unpaid.items),
    payableList: named(paymentOverview.value.pay.unpaid.items),
  };
});

// お支払いアシスタントはヘッダー（AppHeader）のアイコンから全ページで開けます。

// ==========================================
// 🌟 1. 名前とアイコン取得の効率化（mainブランチの機能）
// ==========================================
const userCache = reactive({});

const getUserInfo = async (uid) => {
  if (!uid) return { name: "不明", photo: "" };
  if (userCache[uid]) return userCache[uid];

  try {
    const userDoc = await getDoc(doc(db, "users", uid));
    if (userDoc.exists()) {
      const data = userDoc.data();
      // 写真が無い人は名前の頭文字で描くので、色はここでは持たない
      const userInfo = {
        name: data.name || "不明",
        photo: data.photoURL || data.photo || ""
      };
      userCache[uid] = userInfo;
      return userInfo;
    }
    return { name: "不明", photo: "" };
  } catch (error) {
    console.error("User info fetch error:", error);
    return { name: "不明", photo: "" };
  }
};

const getUserName = async (uid) => {
  const info = await getUserInfo(uid);
  return info.name;
};

// ==========================================
// 🌟 2. イベント一覧の購読（リアルタイム）
// ==========================================
// 一度きりの取得だと、ゲストで始めた直後にデモデータの作成が間に合わず
// 「進行中のイベントはありません」のまま更新されなかった。
// ログインが確定してから購読を張り、後からデータが増えても自動で反映する。
let eventsSeq = 0; // 整形が非同期なので、古い結果で新しい結果を上書きしないための通し番号

const subscribeEvents = (myUid) => {
  if (unsubEvents) { unsubEvents(); unsubEvents = null; }
  if (!myUid) { ongoingEvents.value = []; loading.value = false; return; }

  loading.value = true;
  const q = query(collection(db, "events"), where("participants", "array-contains", myUid));

  eventsFailed.value = false;
  const isUnknown = unknownEmptyWatcher();
  unsubEvents = onSnapshot(q, { includeMetadataChanges: true }, async (snapshot) => {
    const seq = ++eventsSeq;
    eventsFailed.value = isUnknown(snapshot);
    try {
      const rawEvents = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(event => !(event.hiddenBy || []).includes(myUid)); // 自分がゴミ箱に入れたイベントは非表示

      const formattedEvents = await Promise.all(rawEvents.map(async (event) => {
        const uids = event.participants || [];
        const members = await Promise.all(uids.slice(0, 4).map((uid) => getUserInfo(uid)));

        return {
          ...event,
          invitationCode: event.invitationCode || 'N/A',
          amount: `¥${(event.totalAmount || 0).toLocaleString()}`,
          members
        };
      }));

      if (seq !== eventsSeq) return; // 追い越された古い結果は捨てる
      // 終了したイベントは「進行中」に出さない。並びはイベント一覧と同じ新しい順。
      ongoingEvents.value = ongoingEventsOf(formattedEvents, myUid);
    } catch (error) {
      console.error("イベントの整形に失敗:", error);
    } finally {
      if (seq === eventsSeq) loading.value = false;
    }
  }, (error) => {
    console.error("イベント取得に失敗:", error);
    eventsFailed.value = true;
    loading.value = false;
  });
};

// --- 取引情報の監視ロジック ---
let unsubReceivable = null;
let unsubPayable = null;
let unsubInvites = null;
let unsubEvents = null;
let unsubAuth = null;

onMounted(() => {
  unsubAuth = onAuthStateChanged(auth, (user) => {
    // ログイン状態が変わったら、前の人の購読は必ず外してから張り直す
    if (unsubInvites) { unsubInvites(); unsubInvites = null; }
    if (unsubReceivable) { unsubReceivable(); unsubReceivable = null; }
    if (unsubPayable) { unsubPayable(); unsubPayable = null; }
    summaryUid.value = user?.uid || '';
    receivingTransactions.value = [];
    payingTransactions.value = [];
    receiveReady.value = false;
    payReady.value = false;
    summaryFailed.value = {};
    if (!user) invites.value = [];
    subscribeEvents(user ? user.uid : null);
    if (user) {
      const myUid = user.uid;

      // 届いている招待を監視（イベント一覧と同じ内容を先頭に出す）
      unsubInvites = subscribePendingInvites(myUid, (list) => { invites.value = list; });

      const watchSide = (field, target, ready, isUnknown = unknownEmptyWatcher()) => onSnapshot(
        query(collection(db, 'transactions'), where(field, '==', myUid)),
        { includeMetadataChanges: true },
        snapshot => {
          if (summaryUid.value !== myUid) return;
          // サーバーにつながらないときの空の結果は「0円」ではない。つながると同じ購読に続きが届く
          const unknown = isUnknown(snapshot);
          summaryFailed.value = { ...summaryFailed.value, [field]: unknown };
          if (unknown) return;
          target.value = snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
          ready.value = true;
          const opposite = field === 'paidToId' ? 'paidById' : 'paidToId';
          for (const uid of new Set(target.value.map(t => t[opposite]).filter(Boolean))) getUserInfo(uid);
        },
        error => {
          if (summaryUid.value !== myUid) return;
          console.error('支払い状況を取得できませんでした:', error);
          summaryFailed.value = { ...summaryFailed.value, [field]: true };
          ready.value = true;
        },
      );
      unsubReceivable = watchSide('paidToId', receivingTransactions, receiveReady);
      unsubPayable = watchSide('paidById', payingTransactions, payReady);
    } else {
      receiveReady.value = true;
      payReady.value = true;
    }
  });
});

onUnmounted(() => {
  if (unsubReceivable) unsubReceivable();
  if (unsubPayable) unsubPayable();
  if (unsubInvites) unsubInvites();
  if (unsubEvents) unsubEvents();
  if (unsubAuth) unsubAuth(); // 監視が残り続けて二重購読になるのを防ぐ
});

// 🌟 コピー完了の alert を美しいモーダルに！ (Eventブランチの機能)
const copyCode = (code) => {
  if (!code) {
    showModal({ type: 'error', title: 'エラー', message: 'コードがありません' });
    return;
  }
  navigator.clipboard.writeText(code)
    .then(() => {
      showModal({ type: 'success', title: 'コピー完了', message: '招待コードをコピーしました！LINE等でシェアしましょう。' });
    })
    .catch(() => {
      showModal({ type: 'error', title: 'エラー', message: 'コピーに失敗しました' });
    });
};

// 🌟 イベントの削除＝イベント詳細と同じソフト削除（自分の画面から非表示＋ゴミ箱＋相手へ確認通知）
//    ※以前ここにあった「全員分を完全削除する」旧処理は危険なため廃止
const deleteEvent = async (id) => {
  const ev = ongoingEvents.value.find(e => e.id === id) || selectedEvent.value || {};
  selectedEvent.value = null; // 先にポップアップを閉じて、確認を1つだけにする
  showModal({
    type: 'warning',
    title: 'イベントを削除しますか？',
    message: 'このイベントを自分の画面から非表示にします。イベント一覧の「非表示にしたイベント」から戻せます（相手の画面には残ります）。',
    showCancel: true,
    confirmText: '削除する',
    withReason: true,
    reasonPlaceholder: '削除の理由を書けます（任意・参加者に届きます）',
    onConfirm: async (reason) => {
      try {
        const myUid = auth.currentUser?.uid;
        if (!myUid) return;
        // 自分の画面からだけ非表示にする
        await updateDoc(doc(db, "events", id), { hiddenBy: arrayUnion(myUid) });
        // ゴミ箱に控えを残す（7日以内なら復元可）
        const evTrashRef = await addDoc(collection(db, "users", myUid, "trash"), {
          type: 'event',
          eventId: id,
          eventName: ev.name || 'イベント',
          eventTag: ev.tag || 'その他',
          trashedAt: serverTimestamp(),
          status: 'trashed',
        });
        // 他の参加者へ「抜けました。正しいですか？」を届ける
        const myNm = await getMyName();
        const evDoc = await getDoc(doc(db, "events", id));
        const parts = evDoc.exists() ? (evDoc.data().participants || []) : [];
        for (const uid of parts) {
          if (uid === myUid) continue;
          try {
            await addDoc(collection(db, "notifications"), {
              toUserId: uid, type: 'event_left_check',
              eventId: id, eventName: ev.name || 'イベント',
              trashId: evTrashRef.id,
              fromUserId: myUid, fromUserName: myNm,
              userMessage: reason || null,
              isRead: false, createdAt: serverTimestamp(),
            });
          } catch (e) {}
        }
        ongoingEvents.value = ongoingEvents.value.filter(e => e.id !== id);
      } catch (error) {
        console.error("イベント削除エラー:", error);
        showModal({ type: 'error', title: 'エラー', message: '削除に失敗しました' });
      }
    }
  });
};

const goToEventDetail = (id) => {
  selectedEvent.value = null;
  router.push(`/event/${id}`);
};
</script>

<style scoped>
.home {
  padding: 4px 16px 28px;
}

.ongoing { padding-top: 14px; }
.ongoing__head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 10px;
}
.section-title { font-size: 17px; font-weight: var(--fw-bold); color: var(--c-ink); }
.ongoing__all { color: var(--c-brand); font-size: 13px; font-weight: var(--fw-bold); }

.ongoing__list { display: flex; flex-direction: column; gap: 12px; }

.ongoing__empty {
  text-align: center;
  color: var(--c-text-faint);
  padding: 36px 20px;
  font-size: 14px;
  font-weight: var(--fw-medium);
  background: var(--c-surface);
  border-radius: var(--r-lg);
  border: 1px dashed var(--c-line-bold);
}
.ongoing__empty-text { margin-bottom: 16px; }

/* 0件のときの導線 */
.empty-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 260px;
  margin: 0 auto;
}
.empty-actions .btn-brand { font-size: 15px; padding: 13px 16px; }
.empty-actions .btn-outline { font-size: 14px; padding: 12px 16px; }

/* イベントカード */
.ev {
  background: var(--c-surface);
  border-radius: var(--r-lg);
  padding: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  box-shadow: var(--shadow-card);
  transition: transform 0.15s ease;
}
.ev:active { transform: scale(0.985); }

.ev__tag {
  flex-shrink: 0;
  background: var(--c-brand-weak);
  color: var(--c-brand-strong);
  font-size: 11px;
  font-weight: var(--fw-bold);
  padding: 5px 11px;
  border-radius: var(--r-pill);
}
.ev__info { flex: 1; min-width: 0; }
.ev__name {
  font-size: 16px;
  font-weight: var(--fw-bold);
  color: var(--c-ink);
  margin-bottom: 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ev__members { display: flex; align-items: center; }
.ev__circle {
  width: 26px; height: 26px; border-radius: 50%;
  border: 2px solid var(--c-surface); margin-left: -9px; object-fit: cover;
  background: var(--c-line-bold);
}
.ev__circle:first-child { margin-left: 0; }
.ev__more {
  width: 26px; height: 26px; border-radius: 50%;
  border: 2px solid var(--c-surface); margin-left: -9px;
  background: var(--c-surface-2); color: var(--c-text-sub);
  font-size: 10px; font-weight: var(--fw-bold);
  display: flex; align-items: center; justify-content: center;
}
.ev__amount { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; }
.ev__amount-label { font-size: 10px; color: var(--c-text-sub); font-weight: var(--fw-medium); }
.ev__amount-value { font-size: 17px; font-weight: var(--fw-black); color: var(--c-ink); }

/* 詳細モーダル */
.modal-overlay {
  position: fixed; inset: 0;
  background: var(--c-overlay);
  display: flex; justify-content: center; align-items: center;
  z-index: 2000; padding: 20px;
}
.detail-modal {
  background: var(--c-surface);
  width: 100%; max-width: 400px;
  border-radius: var(--r-xl);
  padding: 26px;
  box-shadow: var(--shadow-pop);
}
.modal-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
.modal-tag {
  background: var(--c-brand-weak); color: var(--c-brand-strong);
  font-size: 12px; font-weight: var(--fw-bold); padding: 6px 14px; border-radius: var(--r-pill);
}
.close-btn { font-size: 26px; color: var(--c-text-faint); line-height: 1; }
.modal-title { font-size: 22px; font-weight: var(--fw-black); color: var(--c-ink); margin-bottom: 22px; }
.modal-section { margin-bottom: 20px; }
.modal-section label { display: block; font-size: 12px; color: var(--c-text-sub); font-weight: var(--fw-bold); margin-bottom: 8px; }
.modal-text {
  background: var(--c-surface-2); padding: 14px; border-radius: var(--r-md);
  font-size: 14px; color: var(--c-text); border: 1px solid var(--c-line);
}
.modal-code-box {
  display: flex; justify-content: space-between; align-items: center;
  background: var(--c-brand-deep); padding: 14px 18px; border-radius: var(--r-md);
}
.modal-code { color: #fff; font-size: 26px; font-weight: var(--fw-bold); letter-spacing: 5px; }
.modal-copy-btn { background: #fff; color: var(--c-brand-deep); padding: 8px 16px; border-radius: var(--r-sm); font-size: 12px; font-weight: var(--fw-bold); }
.modal-copy-btn:active { transform: scale(0.96); }
.modal-footer { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.go-detail-btn { background: var(--c-brand); color: #fff; padding: 15px; border-radius: var(--r-md); font-size: 15px; font-weight: var(--fw-bold); }
.go-detail-btn:active { transform: scale(0.98); background: var(--c-brand-strong); }
.delete-btn { background: #fff; border: 1.5px solid var(--c-danger); color: var(--c-danger); padding: 13px; border-radius: var(--r-md); font-size: 14px; font-weight: var(--fw-bold); }
.delete-btn:active { background: var(--c-danger-weak); }
.cancel-btn { background: var(--c-surface-2); color: var(--c-text-sub); padding: 13px; border-radius: var(--r-md); font-size: 14px; font-weight: var(--fw-bold); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
