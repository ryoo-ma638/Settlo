<template>
  <div class="notification-wrapper" :class="{ 'static-mode': isStatic }">
    <button v-if="!isStatic" class="icon-btn" data-tour="bell" @click="showModal = true" aria-label="お知らせ">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
      </svg>
      <NotifBadge :count="totalNotifs" />
    </button>

    <Teleport to="body" v-if="!isStatic">
      <transition name="fade">
        <div v-if="showModal" class="modal-overlay" @click.self="showModal = false">
          <div class="modal-window">
            <h2 class="modal-title">お知らせ</h2>
            <div class="notification-list" data-tour="notif-panel">

              <div v-for="req in paymentReqs" :key="req.id" class="notif-item" :class="notifClass(req)">
                <div class="notif-body">
                  <p><strong>{{ senderName(req) }}</strong>{{ notifText(req) }}</p>
                  <p v-if="req.message && !isEventSettlementType(req.type)" class="notif-sub">{{ req.message }}</p>
                  <p v-if="req.userMessage" class="notif-msg">{{ req.userMessage }}</p>
                  <p v-if="req.changes" class="notif-changes">{{ req.changes }}</p>
                  <div class="notif-actions">
                    <template v-if="req.type === 'event_invite'">
                      <button class="mini-btn" @click="acceptInvite(req)">参加する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectInvite(req)">心当たりがない</button>
                    </template>
                    <template v-else-if="isEventSettlementType(req.type)">
                      <button class="mini-btn" @click="openEventSettlement(req)">{{ req.type === 'event_settlement_approval_request' ? '受取確認へ' : 'まとめて精算を見る' }}</button>
                    </template>
                    <template v-else-if="req.type === 'event_end_request'">
                      <button class="mini-btn" @click="acceptEventEnd(req)">終了する</button>
                      <button class="mini-btn mini-btn--ghost" @click="declineEventEnd(req)">まだ続ける</button>
                    </template>
                    <template v-else-if="req.type === 'settlement_restore_request'">
                      <button class="mini-btn" @click="approveRestore(req)">承認する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectRestore(req)">拒否する</button>
                    </template>
                    <template v-else-if="req.type === 'event_rejoin_request'">
                      <button class="mini-btn" @click="approveRejoin(req)">承認する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectRejoin(req)">拒否する</button>
                    </template>
                    <template v-else-if="req.type === 'event_join_request'">
                      <button class="mini-btn" @click="approveJoin(req)">承認する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectJoin(req)">拒否する</button>
                    </template>
                    <template v-else-if="req.type === 'approval_request' || (!req.type && req.transactionId)">
                      <button class="mini-btn" @click="approveTx(req)">承認する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectTx(req)">拒否する</button>
                      <button class="mini-btn mini-btn--ghost" @click="goToPaymentDetail(req)">詳細</button>
                    </template>
                    <template v-else-if="isInfoOnly(req.type)">
                      <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
                    </template>
                    <template v-else-if="isRemovedType(req.type)">
                      <button class="mini-btn" @click="judgeOk(req)">正しい</button>
                      <button class="mini-btn mini-btn--ghost" @click="judgeNg(req)">正しくない</button>
                      <button class="mini-btn mini-btn--ghost" @click="keepUnread()">確認</button>
                    </template>
                    <template v-else-if="isJudgeType(req.type)">
                      <button class="mini-btn" @click="judgeOk(req)">正しい</button>
                      <button class="mini-btn mini-btn--ghost" @click="judgeNg(req)">正しくない</button>
                    </template>
                    <template v-else-if="req.type === 'thread_reply'">
                      <button class="mini-btn" @click="openThreadFromReply(req)">会話を開く</button>
                    </template>
                    <template v-else-if="req.type === 'payment_added'">
                      <button class="mini-btn" @click="goToPaymentDetail(req)">イベントを見る</button>
                      <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
                    </template>
                    <template v-else>
                      <button class="mini-btn" @click="goToPaymentDetail(req)">{{ notifAction(req) }}</button>
                      <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
                    </template>
                    <button v-if="canReply(req)" class="mini-btn mini-btn--ghost" @click="openThread(req)">返信</button>
                  </div>
                </div>
              </div>

              <div v-for="req in friendReqs" :key="req.id" class="notif-item notif-item--friend">
                <div class="notif-body">
                  <template v-if="req.status === 'pending'">
                    <p>{{ req.formName }}さんから友達申請が届いています</p>
                    <p v-if="req.userMessage" class="notif-msg">{{ req.userMessage }}</p>
                    <div class="notif-actions">
                      <button class="mini-btn" @click="acceptRequest(req)">承認する</button>
                      <button class="mini-btn mini-btn--ghost" @click="rejectFriendRequest(req)">拒否する</button>
                    </div>
                  </template>
                  <template v-else-if="req.status === 'accepted'">
                    <p>{{ req.formName }}さんとフレンドになりました</p>
                    <button class="mini-btn mini-btn--ghost" @click="deleteNotification(req.id)">確認</button>
                  </template>
                </div>
              </div>

              <div v-if="totalNotifs === 0" class="empty-msg">{{ emptyText }}</div>

              <!-- 一度確認したお知らせも消さずに残す。あとから必ず見返せるようにするため。
                   答える必要があるお知らせは、答えるまで上の一覧に残るのでここには出ない。 -->
              <div v-if="pastTotal" class="past-block">
                <button class="past-toggle" type="button" :aria-expanded="showPast" @click="showPast = !showPast">
                  <span>過去のお知らせ（{{ pastTotal }}件）</span>
                  <span class="past-chevron" :class="{ open: showPast }" aria-hidden="true">⌄</span>
                </button>
                <div v-if="showPast" class="past-list">
                  <div v-for="req in pastNotifs" :key="req.id" class="notif-item notif-item--past">
                    <div class="notif-body">
                      <p><strong>{{ senderName(req) }}</strong>{{ notifText(req) }}</p>
                      <p v-if="req.message && !isEventSettlementType(req.type)" class="notif-sub">{{ req.message }}</p>
                      <!-- 何の知らせだったのかを開いて確かめられるようにする -->
                      <span class="past-actions">
                        <button class="past-detail-toggle" @click="togglePast(req.id)">
                          {{ openedPastId === req.id ? '閉じる' : '中身を見る' }}
                        </button>
                        <button class="past-detail-toggle past-detail-toggle--del" :disabled="trashingId === req.id" @click="moveToTrash(req)">
                          {{ trashingId === req.id ? '移動中…' : '削除' }}
                        </button>
                      </span>
                      <div v-if="openedPastId === req.id" class="past-detail">
                        <dl v-if="detailOf(req).rows.length" class="past-detail__rows">
                          <div v-for="row in detailOf(req).rows" :key="row.label">
                            <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd>
                          </div>
                        </dl>
                        <p v-if="detailOf(req).note" class="past-detail__note">{{ detailOf(req).note }}</p>
                        <p v-if="detailOf(req).when" class="past-detail__when">届いた日時：{{ detailOf(req).when }}</p>
                        <p v-if="!detailOf(req).rows.length && !detailOf(req).note" class="past-detail__none">
                          このお知らせには、これ以上の内訳が残っていません。
                        </p>
                      </div>
                    </div>
                  </div>
                  <p v-if="pastNotifs.length < pastTotal" class="past-more">新しい{{ pastNotifs.length }}件を表示しています</p>
                </div>
              </div>
            </div>
            <button class="close-modal-btn" @click="showModal = false">閉じる</button>
          </div>
        </div>
      </transition>
    </Teleport>

    <div v-else class="static-notification-panel">
      <h2 class="sidebar-title">お知らせ</h2>
      <div class="notification-list">
        <div v-for="req in paymentReqs" :key="req.id" class="notif-item" :class="notifClass(req)">
          <div class="notif-body">
            <p><strong>{{ senderName(req) }}</strong>{{ notifText(req) }}</p>
            <p v-if="req.message && !isEventSettlementType(req.type)" class="notif-sub">{{ req.message }}</p>
            <p v-if="req.userMessage" class="notif-msg">{{ req.userMessage }}</p>
            <p v-if="req.changes" class="notif-changes">{{ req.changes }}</p>
            <div class="notif-actions">
              <template v-if="req.type === 'event_invite'">
                <button class="mini-btn" @click="acceptInvite(req)">参加する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectInvite(req)">心当たりがない</button>
              </template>
              <template v-else-if="isEventSettlementType(req.type)">
                <button class="mini-btn" @click="openEventSettlement(req)">{{ req.type === 'event_settlement_approval_request' ? '受取確認へ' : 'まとめて精算を見る' }}</button>
              </template>
              <template v-else-if="req.type === 'event_end_request'">
                      <button class="mini-btn" @click="acceptEventEnd(req)">終了する</button>
                      <button class="mini-btn mini-btn--ghost" @click="declineEventEnd(req)">まだ続ける</button>
                    </template>
                    <template v-else-if="req.type === 'settlement_restore_request'">
                <button class="mini-btn" @click="approveRestore(req)">承認する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectRestore(req)">拒否する</button>
              </template>
              <template v-else-if="req.type === 'event_rejoin_request'">
                <button class="mini-btn" @click="approveRejoin(req)">承認する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectRejoin(req)">拒否する</button>
              </template>
              <template v-else-if="req.type === 'event_join_request'">
                <button class="mini-btn" @click="approveJoin(req)">承認する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectJoin(req)">拒否する</button>
              </template>
              <template v-else-if="req.type === 'approval_request' || (!req.type && req.transactionId)">
                <button class="mini-btn" @click="approveTx(req)">承認する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectTx(req)">拒否する</button>
                <button class="mini-btn mini-btn--ghost" @click="goToPaymentDetail(req)">詳細</button>
              </template>
              <template v-else-if="isInfoOnly(req.type)">
                <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
              </template>
              <template v-else-if="isRemovedType(req.type)">
                <button class="mini-btn" @click="judgeOk(req)">正しい</button>
                <button class="mini-btn mini-btn--ghost" @click="judgeNg(req)">正しくない</button>
                <button class="mini-btn mini-btn--ghost" @click="keepUnread()">確認</button>
              </template>
              <template v-else-if="isJudgeType(req.type)">
                <button class="mini-btn" @click="judgeOk(req)">正しい</button>
                <button class="mini-btn mini-btn--ghost" @click="judgeNg(req)">正しくない</button>
              </template>
              <template v-else-if="req.type === 'thread_reply'">
                <button class="mini-btn" @click="openThreadFromReply(req)">会話を開く</button>
              </template>
              <template v-else-if="req.type === 'payment_added'">
                <button class="mini-btn" @click="goToPaymentDetail(req)">イベントを見る</button>
                <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
              </template>
              <template v-else>
                <button class="mini-btn" @click="goToPaymentDetail(req)">{{ notifAction(req) }}</button>
                <button class="mini-btn mini-btn--ghost" @click="dismissNotif(req)">確認</button>
              </template>
              <button v-if="canReply(req)" class="mini-btn mini-btn--ghost" @click="openThread(req)">返信</button>
            </div>
          </div>
        </div>
        <div v-for="req in friendReqs" :key="req.id" class="notif-item notif-item--friend">
          <div class="notif-body">
            <template v-if="req.status === 'pending'">
              <p>{{ req.formName }}さんから友達申請が届いています</p>
              <p v-if="req.userMessage" class="notif-msg">{{ req.userMessage }}</p>
              <div class="notif-actions">
                <button class="mini-btn" @click="acceptRequest(req)">承認する</button>
                <button class="mini-btn mini-btn--ghost" @click="rejectFriendRequest(req)">拒否する</button>
              </div>
            </template>
            <template v-else-if="req.status === 'accepted'">
              <p>{{ req.formName }}さんとフレンドになりました</p>
              <button class="mini-btn mini-btn--ghost" @click="deleteNotification(req.id)">確認</button>
            </template>
          </div>
        </div>
        <div v-if="totalNotifs === 0" class="empty-msg">{{ emptyText }}</div>

        <!-- 一度確認したお知らせも消さずに残す。あとから必ず見返せるようにするため。
             答える必要があるお知らせは、答えるまで上の一覧に残るのでここには出ない。 -->
        <div v-if="pastTotal" class="past-block">
          <button class="past-toggle" type="button" :aria-expanded="showPast" @click="showPast = !showPast">
            <span>過去のお知らせ（{{ pastTotal }}件）</span>
            <span class="past-chevron" :class="{ open: showPast }" aria-hidden="true">⌄</span>
          </button>
          <div v-if="showPast" class="past-list">
            <div v-for="req in pastNotifs" :key="req.id" class="notif-item notif-item--past">
              <div class="notif-body">
                <p><strong>{{ senderName(req) }}</strong>{{ notifText(req) }}</p>
                <p v-if="req.message && !isEventSettlementType(req.type)" class="notif-sub">{{ req.message }}</p>
                <span class="past-actions">
                  <button class="past-detail-toggle" @click="togglePast(req.id)">
                    {{ openedPastId === req.id ? '閉じる' : '中身を見る' }}
                  </button>
                  <button class="past-detail-toggle past-detail-toggle--del" :disabled="trashingId === req.id" @click="moveToTrash(req)">
                    {{ trashingId === req.id ? '移動中…' : '削除' }}
                  </button>
                </span>
                <div v-if="openedPastId === req.id" class="past-detail">
                  <dl v-if="detailOf(req).rows.length" class="past-detail__rows">
                    <div v-for="row in detailOf(req).rows" :key="row.label">
                      <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd>
                    </div>
                  </dl>
                  <p v-if="detailOf(req).note" class="past-detail__note">{{ detailOf(req).note }}</p>
                  <p v-if="detailOf(req).when" class="past-detail__when">届いた日時：{{ detailOf(req).when }}</p>
                  <p v-if="!detailOf(req).rows.length && !detailOf(req).note" class="past-detail__none">
                    このお知らせには、これ以上の内訳が残っていません。
                  </p>
                </div>
              </div>
            </div>
            <p v-if="pastNotifs.length < pastTotal" class="past-more">新しい{{ pastNotifs.length }}件を表示しています</p>
          </div>
        </div>
      </div>
    </div>
  </div>

  <BaseModal
    :show="modalState.show"
    :type="modalState.type"
    :title="modalState.title"
    :message="modalState.message"
    @confirm="modalState.show = false"
    @close="modalState.show = false"
  />

  <BaseModal
    :show="confirmState.show"
    type="warning"
    :title="confirmState.title"
    :message="confirmState.message"
    :showCancel="true"
    confirmText="はい"
    cancelText="いいえ"
    :withReason="confirmState.withReason"
    :reasonPlaceholder="confirmState.reasonPlaceholder"
    @confirm="doConfirm"
    @cancel="confirmState.show = false"
    @close="confirmState.show = false"
  />
</template>

<script setup>
import { failureReason, isUnknownEmpty, serverReason, unknownEmptyWatcher } from '@/lib/failureReason';
import { ref, computed, onMounted, onUnmounted, reactive } from 'vue';
import { useRouter } from 'vue-router';
import { CLOSE_OVERLAYS_EVENT } from '@/lib/trailProgressSignal.js';
import BaseModal from './BaseModal.vue';
import NotifBadge from './NotifBadge.vue';
import { splitNotifications } from '@/lib/notificationPolicy';
import { notificationDetail } from '@/lib/notificationDetail';
import { endByMe } from '@/lib/eventEnd';
import { db, auth, functions } from '@/firebase';
import { httpsCallable } from 'firebase/functions';
import {
  collection, query, where, onSnapshot, getDocs,
  doc, getDoc, setDoc, deleteDoc, updateDoc, addDoc, serverTimestamp, arrayUnion, arrayRemove, increment
} from 'firebase/firestore';
import { subjectKey, threadIdFor, subjectLabel, resolveThreadForTx, postPaymentEventByTx, resolvePaymentThreadByTx } from '@/lib/thread';
import { logApprovalBoth } from '@/lib/approvalLog';
import { COUNTER_REVERT_TEXT } from '@/lib/settlement';
import { decideSettlementApproval, settlementErrorMessage } from '@/lib/settlementApi';
import { settlementFollowUps } from '@/lib/settlementEffects';
import { UNPAID_PATCH } from '@/lib/transactionPatch';
import { batchBreakdownText } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { getMyName, getUserName, isSelfName } from '@/lib/userName';
import { eventSettlementRouteOf } from '@/lib/eventSettlementGuard';

const router = useRouter();

// 送信者名の表示。保存された名前が空や一人称（あなた/自分）のときは
// users から本当の名前を引き直して出す（古いお知らせの「あなたさん」対策）。
const nameFix = reactive({});
const senderName = (req) => {
  if (!isSelfName(req.fromUserName)) return req.fromUserName;
  return nameFix[req.fromUserId] || '相手';
};
const repairSenderNames = async (list) => {
  const uids = [...new Set(list.filter((r) => r.fromUserId && isSelfName(r.fromUserName)).map((r) => r.fromUserId))];
  for (const uid of uids) {
    if (nameFix[uid]) continue;
    const name = await getUserName(uid, '');
    if (name) nameFix[uid] = name;
  }
};

// 件（〜の件）の会話スレッドを開く（無ければ ThreadView 側で作られる）
const openThread = (req) => {
  const myUid = auth.currentUser?.uid;
  const otherUid = req.fromUserId;
  if (!myUid || !otherUid) return;
  const id = threadIdFor(myUid, otherUid, subjectKey(req));
  showModal.value = false;
  const other = senderName(req);
  router.push({ name: 'Thread', params: { id }, query: {
    label: subjectLabel(req), other: otherUid, otherName: other,
    eventId: req.eventId || '',
    tx: req.transactionId || '', // 承認待ちの取引なら返信画面で承認/拒否できるように
    seedText: req.userMessage || '', seedFrom: otherUid, seedFromName: other,
  }});
};
// 「〜の件で返信」のお知らせから会話を開く
const openThreadFromReply = async (req) => {
  showModal.value = false;
  try { await updateDoc(doc(db, 'notifications', req.id), { isRead: true }); } catch (e) {}
  router.push({ name: 'Thread', params: { id: req.threadId }, query: {
    label: req.threadLabel || '取引の件', other: req.fromUserId, otherName: senderName(req),
  }});
};
const friendReqs = ref([]);
// 受け取ったお知らせ全部（既読も含む）。ここから「いま出す分」と「過去」に分ける。
const allPaymentNotifs = ref([]);
const notifSplit = computed(() => splitNotifications(allPaymentNotifs.value));
// いま出す分＝未読。答える必要があるものは、答えるまで既読にならないので残り続ける。
const paymentReqs = computed(() => notifSplit.value.active);
// 過去＝確認済み・答え終わったもの。消さずに残す。
const pastNotifs = computed(() => notifSplit.value.archived);
const pastTotal = computed(() => notifSplit.value.archivedTotal);
const showPast = ref(false);
// 過去のお知らせは、押した1件だけ中身を開く
const openedPastId = ref('');
const togglePast = (id) => { openedPastId.value = openedPastId.value === id ? '' : id; };
const detailOf = (req) => notificationDetail(req);

// 🌟 過去のお知らせを「元に戻す」画面へ移す。
//    消さずに印を付けるだけなので、あとから中身を確かめられる。
//    そこから7日で自動的に消える（定期処理）。
const trashingId = ref('');
// 🌟「〇〇さんがイベントを終了しました。あなたも終了しますか？」への返事。
//    お金は動かない。自分の分を終えるか、まだ続けるかだけ。
const acceptEventEnd = async (req) => {
  if (!req?.eventId) return;
  try {
    const me = auth.currentUser?.uid;
    const snap = await getDoc(doc(db, 'events', req.eventId));
    if (!snap.exists()) {
      notice('error', '終了できませんでした', 'このイベントは見つかりませんでした。');
      return;
    }
    const { endedBy, endsEvent } = endByMe({ id: snap.id, ...snap.data() }, me);
    const patch = { endedBy };
    if (endsEvent) { patch.ended = true; patch.endedAt = serverTimestamp(); }
    await updateDoc(doc(db, 'events', req.eventId), patch);
    await updateDoc(doc(db, 'notifications', req.id), { isRead: true, readAt: serverTimestamp() });
    notice('success', '終了しました', endsEvent
      ? '全員が終えたので、イベントが終了しました。記録は残ります。'
      : 'あなたの画面では終了済みになりました。');
  } catch (e) {
    console.error('イベント終了の返事に失敗:', e);
    notice('error', '終了できませんでした', failureReason(e));
  }
};
const declineEventEnd = async (req) => {
  try {
    await updateDoc(doc(db, 'notifications', req.id), { isRead: true, readAt: serverTimestamp() });
    notice('info', 'そのままにしました', 'このイベントはあなたの画面では続いたままです。あとから終了できます。');
  } catch (e) {
    console.error('イベント終了の返事に失敗:', e);
  }
};

const moveToTrash = async (req) => {
  if (!req?.id || trashingId.value) return;
  trashingId.value = req.id;
  try {
    await updateDoc(doc(db, 'notifications', req.id), {
      inTrash: true,
      trashedAt: serverTimestamp(),
    });
    if (openedPastId.value === req.id) openedPastId.value = '';
    notice('success', '移動しました', 'マイページの「元に戻す」から確かめられます。7日で自動的に消えます。');
  } catch (e) {
    console.error('お知らせの移動に失敗:', e);
    notice('error', '移動できませんでした', failureReason(e));
  } finally {
    trashingId.value = '';
  }
};
const EVENT_SETTLEMENT_TYPES = [
  'event_settlement_started',
  'event_settlement_approval_request',
  'event_settlement_rejected',
  'event_settlement_approved',
];
const isEventSettlementType = (type) => EVENT_SETTLEMENT_TYPES.includes(type);
const openEventSettlement = (req) => {
  showModal.value = false;
  const target = eventSettlementRouteOf({
    eventId: req.eventId,
    eventSettlementPlanId: req.planId,
  }, {
    ...(req.legId ? { leg: req.legId } : {}),
    ...(req.paymentRequestId ? { request: req.paymentRequestId } : {}),
  });
  if (target) router.push(target);
};

// まとめ精算のお知らせから「相殺の内訳」を組み立てる。
// 内訳を持たない古いお知らせは null＝従来どおりの文言になる。
const notifBatch = (req) => {
  if (!req || !req.batchGross || !req.batchOffset) return null;
  return {
    gross: req.batchGross,
    offset: req.batchOffset,
    net: req.amount || 0,
    count: req.count || (req.transactionIds || []).length,
    counterCount: req.batchCounterCount || (req.counterTransactionIds || []).length,
    payerUid: req.fromUserId,
    receiverUid: req.toUserId,
  };
};

// 通知タイプごとの表示文言・ボタン
const notifText = (req) => {
  if (req.type === 'payment_added') return `さんが「${req.itemName || '支払い'}」（¥${Number(req.amount || 0).toLocaleString()}）を追加しました`;
  if (req.type === 'event_end_request') return `さんがイベント「${req.eventName || ''}」を終了しました。精算は残っていません。あなたも終了しますか？`;
  if (req.type === 'event_settlement_started') return `さんがイベント「${req.eventName || ''}」のまとめて精算を始めました。これまでの未払い・受け取りはこの精算にまとめられ、支払い画面からは外れています。${req.message || ''}`;
  if (req.type === 'event_settlement_approval_request') return `さんからまとめて精算の受取確認が届いています（¥${(req.amount || 0).toLocaleString()}）`;
  if (req.type === 'event_settlement_rejected') return `さんがまとめて精算の入金を確認できませんでした（¥${(req.amount || 0).toLocaleString()}）`;
  if (req.type === 'event_settlement_approved') return `さんがまとめて精算の受取を確認しました（¥${(req.amount || 0).toLocaleString()}）`;
  if (req.type === 'approval_rejected') return 'さんがあなたの承認リクエストを拒否しました';
  if (req.type === 'payment_reminder') return 'さんから支払いの催促が届いています';
  if (req.type === 'thread_reply') return `さんが「${req.threadLabel || '取引の件'}」で返信しました`;
  if (req.type === 'payment_edited') return `さんが「${req.itemName || '支払い'}」（¥${(req.amount || 0).toLocaleString()}）を編集しました`;
  if (req.type === 'payment_deleted') return `さんが「${req.itemName || '支払い'}」（¥${(req.amount || 0).toLocaleString()}）を削除しました。これは正しいですか？`;
  if (req.type === 'event_edited') return `さんがイベント「${req.eventName || ''}」を編集しました`;
  if (req.type === 'event_invite') return `さんがイベント「${req.eventName || ''}」に招待しています。心当たりはありますか？`;
  if (req.type === 'invite_rejected') return `さんがイベント「${req.eventName || ''}」への招待を拒否しました。内容が正しいか再確認してください`;
  if (req.type === 'event_joined') return `さんがイベント「${req.eventName || ''}」に参加しました`;
  if (req.type === 'event_restored') return `さんがイベント「${req.eventName || ''}」に戻ってきました（非表示から復元）。これは正しいですか？`;
  if (req.type === 'settlement_restore_request') return `さんが決済「${req.itemName || ''}」（¥${(req.amount || 0).toLocaleString()}）を未精算に戻したいそうです。承認しますか？`;
  if (req.type === 'settlement_restore_approved') return `さんが「${req.itemName || ''}」を未精算に戻すことを承認しました`;
  if (req.type === 'settlement_restore_rejected') return `さんが「${req.itemName || ''}」を未精算に戻すことを拒否しました。これは正しいですか？（正しくない＝もう一度依頼します）`;
  if (req.type === 'payment_completed') return 'さんとの支払いが完了しました！';
  if (req.type === 'friend_removed') return 'さんがあなたをフレンドから削除しました。これは正しいですか？（正しくない＝もう一度フレンド申請を送ります）';
  if (req.type === 'event_member_removed') return `さんがあなたをイベント「${req.eventName || ''}」から外しました。これは正しいですか？（正しくない＝参加のリクエストを送ります）`;
  if (req.type === 'event_rejoin_request') return `さんがイベント「${req.eventName || ''}」に参加したいとリクエストしています`;
  if (req.type === 'event_rejoin_approved') return `さんがイベント「${req.eventName || ''}」への参加を承認しました`;
  if (req.type === 'event_rejoin_rejected') return `さんがイベント「${req.eventName || ''}」への参加リクエストを拒否しました`;
  if (req.type === 'event_join_request') return `さんがイベント「${req.eventName || ''}」に参加をリクエストしています`;
  if (req.type === 'event_join_approved') return `さんがイベント「${req.eventName || ''}」への参加を承認しました`;
  if (req.type === 'event_join_rejected') return `さんがイベント「${req.eventName || ''}」への参加リクエストを拒否しました`;
  if (req.type === 'payment_reverted') return `さんが「${req.itemName || ''}」を未精算に戻しました（未払いに戻りました）`;
  if (req.type === 'profile_updated') return 'さんがプロフィールを更新しました';
  if (req.type === 'restore_check') return `さんが「${req.itemName || ''}」（¥${(req.amount || 0).toLocaleString()}）の削除を取り消して元に戻しました。こちらで正しいですか？`;
  if (req.type === 'restore_reverted') return `さんが「正しくない」を選び、「${req.itemName || ''}」を削除した状態に戻しました。これは正しいですか？（正しくない＝もう一度元に戻します）`;
  if (req.type === 'payment_delete_rejected') return `さんは「${req.itemName || ''}」の削除は正しくないと考えています。これは正しいですか？（正しい＝元に戻します／正しくない＝削除を続けます）`;
  if (req.type === 'event_left_check') return `さんがイベント「${req.eventName || ''}」から抜けました（自分の画面から削除）。これは正しいですか？`;
  if (req.type === 'event_left_rejected') return `さんは、あなたがイベント「${req.eventName || ''}」から抜けたのは正しくないと考えています。これは正しいですか？（正しい＝イベントに戻ります／正しくない＝削除を続けます）`;
  if (req.type === 'event_restore_rejected') return `さんが「正しくない」を選び、イベント「${req.eventName || ''}」を再び非表示にしました。これは正しいですか？（正しくない＝もう一度復帰します）`;
  if (req.type === 'approval_request' && (req.batch || (Array.isArray(req.transactionIds) && req.transactionIds.length > 1))) {
    // 双方向のまとめ精算は、あなたの未払いと相殺されている（拒否すると両方向が未払いに戻る）。
    // 承認待ち一覧・決済の詳細と同じ言い回しで「対象／相殺／実質」を出す。
    const detail = batchBreakdownText(notifBatch(req), auth.currentUser?.uid);
    if (detail) return `さんがまとめて精算しました（${detail}）。受け取りを承認しますか？`;
    return `さんがまとめて精算しました（${req.count || req.transactionIds.length}件・¥${(req.amount || 0).toLocaleString()}）。受け取りを承認しますか？`;
  }
  return 'さんから支払いの承認リクエストが届いています';
};
const notifAction = (req) => {
  if (req.type === 'payment_added') return 'イベントを見る';
  if (req.type === 'approval_rejected') return 'もう一度支払う';
  if (req.type === 'payment_reminder') return '支払う';
  if (['payment_edited', 'payment_reverted', 'event_edited', 'invite_rejected', 'event_joined', 'settlement_restore_approved', 'settlement_restore_rejected', 'event_left_rejected', 'event_restore_rejected', 'event_rejoin_approved', 'event_join_approved'].includes(req.type)) return 'イベントを見る';
  if (req.type === 'payment_deleted' || req.type === 'payment_completed') return '確認';
  return '詳細を確認する';
};
// 「確認」だけで閉じるお知らせ（行き先の画面が無い・見るものが無いもの）
const INFO_ONLY_TYPES = ['payment_completed', 'profile_updated', 'event_rejoin_rejected', 'event_join_rejected'];
const isInfoOnly = (t) => INFO_ONLY_TYPES.includes(t);
// 削除された・外されたお知らせ（正しい／正しくない／確認 の3択で答える）
const REMOVED_TYPES = ['friend_removed', 'event_member_removed'];
const isRemovedType = (t) => REMOVED_TYPES.includes(t);
// 返信できるお知らせ（フレンドを解除された相手には返信の入口を出さない）
const canReply = (req) => !['thread_reply', 'friend_removed', 'payment_added'].includes(req.type)
  && !isEventSettlementType(req.type) && !!req.fromUserId && !req.batch;
const notifClass = (req) => {
  if (['approval_rejected', 'invite_rejected', 'settlement_restore_rejected', 'restore_reverted', 'event_left_rejected', 'event_restore_rejected', 'event_rejoin_rejected', 'event_join_rejected', 'event_settlement_rejected'].includes(req.type)) return 'notif-item--reject';
  if (['payment_added', 'payment_edited', 'payment_reverted', 'payment_deleted', 'event_edited', 'event_joined', 'event_restored', 'settlement_restore_approved', 'payment_completed', 'profile_updated', 'friend_removed', 'event_member_removed', 'event_rejoin_approved', 'event_join_approved', 'event_settlement_approved'].includes(req.type)) return 'notif-item--info';
  return 'notif-item--pay';
};

// ベルの数字は未読だけ。過去のお知らせは数えない。
const totalNotifs = computed(() => friendReqs.value.length + notifSplit.value.unreadCount);

// 'loading' / 'failed' / 'ready'。読み込めていないのに「ありません」と出さない
const loadState = ref({ friend: 'loading', notice: 'loading' });
const setLoadState = (key, value) => { loadState.value = { ...loadState.value, [key]: value }; };
const emptyText = computed(() => {
  const states = Object.values(loadState.value);
  if (states.includes('failed')) return 'お知らせを読み込めていません。通信できているか確かめて、画面を開き直してください。';
  if (states.includes('loading')) return '読み込み中…';
  return '新しいお知らせはありません';
});
let unsubAuth = null;
let unsubLists = [];
const stopLists = () => { unsubLists.forEach((stop) => stop()); unsubLists = []; };
const failedOn = (key) => (error) => { console.error('お知らせを読み込めませんでした:', error); setLoadState(key, 'failed'); };
onUnmounted(() => { stopLists(); if (unsubAuth) unsubAuth(); });

onMounted(() => {
  unsubAuth = auth.onAuthStateChanged((user) => {
    stopLists(); // 前のログインの購読を残さない
    loadState.value = { friend: 'loading', notice: 'loading' };
    if (!user) {
      friendReqs.value = [];
      allPaymentNotifs.value = [];
      loadState.value = { friend: 'ready', notice: 'ready' };
      return;
    }

    const qFriend = query(
      collection(db, "friendRequests"),
      where("toId", "==", user.uid),
      where("status", "in", ["pending", "accepted"])
    );
    const isFriendUnknown = unknownEmptyWatcher();
    unsubLists.push(onSnapshot(qFriend, { includeMetadataChanges: true }, (snapshot) => {
      friendReqs.value = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLoadState('friend', isFriendUnknown(snapshot) ? 'failed' : 'ready');
    }, failedOn('friend')));

    // 既読も含めて読む。未読だけを読むと、一度確認したお知らせを二度と見返せない。
    // 条件が1つだけなので、複合インデックスは増えない。
    const qPayment = query(
      collection(db, "notifications"),
      where("toUserId", "==", user.uid)
    );
    const isNoticeUnknown = unknownEmptyWatcher();
    unsubLists.push(onSnapshot(qPayment, { includeMetadataChanges: true }, (snapshot) => {
      allPaymentNotifs.value = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLoadState('notice', isNoticeUnknown(snapshot) ? 'failed' : 'ready');
      repairSenderNames(paymentReqs.value); // 名前が壊れているお知らせを補正
    }, failedOn('notice')));
  });
});

const goToPaymentDetail = async (req) => {
  try {
    // 「詳細を見る／イベントを見る」だけでは通知を消さない（承認/拒否/確認したときだけ消える）
    showModal.value = false;
    if (req.type === 'payment_added') {
      if (!req.eventId || !req.historyId) return;
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      router.push(`/event/${encodeURIComponent(req.eventId)}?history=${encodeURIComponent(req.historyId)}`);
      return;
    }
    // 編集/削除通知は該当イベントへ（対象の取引はもう無い/変わっているため）
    if (req.type === 'payment_edited' || req.type === 'payment_deleted') {
      if (req.eventId) router.push(`/event/${req.eventId}`);
      return;
    }
    // 編集/削除/イベント編集/招待拒否/参加/復元/決済戻し結果は該当イベントへ（対象の取引はもう無い/変わっているため）
    if (['payment_edited', 'payment_reverted', 'payment_deleted', 'event_edited', 'invite_rejected', 'event_joined', 'event_restored', 'settlement_restore_approved', 'settlement_restore_rejected', 'restore_reverted', 'event_left_rejected', 'event_restore_rejected', 'event_rejoin_approved', 'event_join_approved'].includes(req.type)) {
      if (req.eventId) router.push(`/event/${req.eventId}`);
      return;
    }
    // 支払い完了のお知らせは既読にするだけ（取引はもう完了している）
    if (req.type === 'payment_completed') return;
    // まとめ精算（複数取引）は、相殺の内訳つきのまとめ詳細へ（記録が無い古いものは承認待ち一覧へ）
    if (req.batch || (Array.isArray(req.transactionIds) && req.transactionIds.length > 1) || !req.transactionId) {
      if (req.batchId) router.push(`/payment-detail/waiting-batch-${req.batchId}`);
      else router.push('/approvals');
      return;
    }
    // 承認リクエストだけ受け取る側（waiting-）。拒否・催促は支払う側（unpaid-）へ。
    const prefix = req.type === 'approval_request' || !req.type ? 'waiting' : 'unpaid';
    router.push(`/payment-detail/${prefix}-${req.transactionId}`);
  } catch (error) {
    console.error("詳細画面への移動に失敗:", error);
  }
};

const deleteNotification = async (notifId) => {
  try { await deleteDoc(doc(db, "friendRequests", notifId)); }
  catch (error) { console.error("通知の削除に失敗しました:", error); notice('error', '消せませんでした', failureReason(error)); }
};

// 友達申請を拒否＝申請を削除（承認/拒否を選ぶまでお知らせに残す）
const rejectFriendRequest = (req) => {
  askConfirm('友達申請を拒否しますか？', `${req.formName || '相手'}さんからの友達申請を削除します。`, async () => {
    try {
      const myUid = auth.currentUser?.uid;
      await logApprovalBoth({ myUid, myName: await getMyName(), otherUid: req.formId, otherName: req.formName, kind: 'friend', outcome: 'rejected' });
      await deleteDoc(doc(db, "friendRequests", req.id));
    }
    catch (e) { console.error("フレンド申請の拒否に失敗:", e); notice('error', '拒否できませんでした', failureReason(e)); }
  });
};

// 支払い系の通知を「確認済み（既読）」にして一覧から消す
const dismissNotif = async (req) => {
  try {
    // 参加リクエストの結果を確認したら、次のリクエストを送れるように送信済みの印を消す
    if (req.type === 'event_rejoin_approved' || req.type === 'event_rejoin_rejected') await clearRejoinMark(req.eventId);
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
  }
  catch (error) { console.error("通知の既読化に失敗しました:", error); notice('error', '既読にできませんでした', failureReason(error)); }
};

// 「確認」＝いまは判断しない。お知らせは未読のまま残し、パネルを閉じるだけ
const keepUnread = () => {
  showModal.value = false;
  showToast('お知らせに残しました。あとで判断できます');
};

const modalState = reactive({ show: false, type: 'success', title: '', message: '' });
// 結果をユーザーに必ず見せる（成功/失敗を黙らせない）
const notice = (type, title, message) => { Object.assign(modalState, { type, title, message, show: true }); };

// 招待の拒否時の二段階確認ダイアログ
const confirmState = reactive({ show: false, title: '', message: '', onConfirm: null, withReason: false, reasonPlaceholder: '' });
const acting = ref(false); // 🌟 承認/拒否/判断ボタンの二重送信ガード（重複通知・重複履歴を防ぐ）
const reservedTransactionFor = async (transactionIds = []) => {
  for (const transactionId of transactionIds) {
    if (!transactionId) continue;
    const snapshot = await getDoc(doc(db, 'transactions', transactionId));
    if (snapshot.exists() && snapshot.data().eventSettlementPlanId) {
      return { id: snapshot.id, ...snapshot.data() };
    }
  }
  return null;
};
const askConfirm = (title, message, onConfirm, opts = {}) => { Object.assign(confirmState, { title, message, onConfirm, withReason: !!opts.withReason, reasonPlaceholder: opts.reasonPlaceholder || 'なぜそう思うか書けます（任意・相手に届きます）', show: true }); };
// 🌟 確認モーダルの「確定」連打を防ぐ（拒否・判断NG・再主張などすべてがここを通る）
const doConfirm = async (reason) => {
  if (acting.value) return;
  const cb = confirmState.onConfirm;
  confirmState.show = false;
  if (!cb) return;
  acting.value = true;
  try { await cb(reason); } finally { acting.value = false; }
};

// 🌟 招待を承認＝自分をイベント参加者に追加＋既存メンバーへ「参加しました」通知
const acceptInvite = async (req) => {
  if (acting.value) return; // 🌟 連打で参加通知が重複するのを防ぐ
  acting.value = true;
  try {
    const myUid = auth.currentUser?.uid;
    if (req.eventId && myUid) {
      // 🌟 2026-10-17 変更。参加はサーバー側（joinEvent）で行う。本人宛の招待があることを確かめ、
      //    鍵付きのイベントなら今までどおりリーダーへ参加リクエストのお知らせを送る。
      const join = httpsCallable(functions, 'joinEvent');
      const { data } = await join({ eventId: req.eventId, message: req.userMessage || '' });
      if (data.status !== 'joined' && data.status !== 'already') {
        await updateDoc(doc(db, "notifications", req.id), { isRead: true });
        showModal.value = false;
        showToast(data.status === 'request_sent' ? 'リーダーの承認待ちです'
          : data.status === 'already_requested' ? 'すでにリクエスト中です。リーダーの承認をお待ちください'
          : 'このイベントは見つかりませんでした');
        return;
      }
    }
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    showModal.value = false;
    if (req.eventId) router.push(`/event/${req.eventId}`);
  } catch (e) { console.error("招待承認エラー:", e); notice('error', '参加できませんでした', serverReason(e)); } finally { acting.value = false; }
};

// 🌟 招待を拒否＝二段階確認 → 招待した人へ「拒否された」通知
const rejectInvite = (req) => {
  askConfirm('本当に心当たりがないですか？', `イベント「${req.eventName || ''}」への招待を拒否します。招待した人に通知されます。`, async () => {
    try {
      const myUid = auth.currentUser?.uid;
      let myName = auth.currentUser?.displayName || 'メンバー';
      try { const md = await getDoc(doc(db, "users", myUid)); if (md.exists() && md.data().name) myName = md.data().name; } catch (e) {}
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId,
        type: 'invite_rejected',
        eventId: req.eventId,
        eventName: req.eventName || '',
        fromUserId: myUid || 'unknown',
        fromUserName: myName,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("招待拒否エラー:", e); notice('error', '辞退できませんでした', failureReason(e)); }
  });
};

// 🌟 支払いの承認リクエストの「承認」「拒否」＝サーバー側（settlementBatch）が取引全件・お知らせ・承認履歴を1回で確定する。
//    まとめ精算は主側（相手が払う分）と、相手がその場で完了にした逆方向の取引をサーバーが取引から集めるので、
//    お知らせに記録された逆方向IDや既読・未読には頼らない。
const decideRequest = async (req, decision, reason) => {
  const myUid = auth.currentUser?.uid;
  if (!myUid) return null;
  // 🌟 まとめ精算は複数取引（transactionIds）／単発は1件（transactionId）
  const ids = Array.isArray(req.transactionIds) && req.transactionIds.length ? req.transactionIds : (req.transactionId ? [req.transactionId] : []);
  if (ids.length === 0) { await updateDoc(doc(db, "notifications", req.id), { isRead: true }); return null; }
  // 画面が見た申請（まとめ精算は内訳ID、単発は申請ID）。今の取引と違えばサーバーが止める＝古い申請から新しい申請を操作しない
  const requestId = req.approvalRequestId || req.batchId || null;
  const shown = Number(req.amount);
  const result = await decideSettlementApproval({
    decision, items: ids.map((id) => ({ id, requestId })), notificationId: req.id,
    expectedAmount: Number.isFinite(shown) && shown > 0 ? shown : null, reason: reason || '',
  });
  // 保存後の付随処理（チャットの経緯・解決済みの片付け）。遅れても失敗しても、お金の更新は再送しない。
  const other = senderName(req);
  const jobs = [];
  if (decision === 'approved') {
    for (const tid of result.transactionIds || []) {
      jobs.push(resolveThreadForTx(myUid, req.fromUserId, tid)); // 1対1チャットを消す
      // グループチャットに経緯を流し、全員完了なら片付ける
      jobs.push(postPaymentEventByTx(tid, { text: `${other}さんの支払いを承認し、精算しました`, kind: 'approved', actorUid: myUid }).then(() => resolvePaymentThreadByTx(tid)));
    }
  } else {
    for (const tid of result.transactionIds || []) jobs.push(postPaymentEventByTx(tid, { text: `${other}さんの支払いを差し戻しました（未払いに戻りました）`, kind: 'rejected', actorUid: myUid }));
    for (const tid of result.counterTransactionIds || []) jobs.push(postPaymentEventByTx(tid, { text: COUNTER_REVERT_TEXT, kind: 'rejected', actorUid: myUid }));
  }
  await settlementFollowUps(jobs);
  return result;
};

const approveTx = async (req) => {
  if (acting.value) return; // 🌟 連打で二重送信しない（サーバー側でも同じ要求は1回しか適用されない）
  acting.value = true;
  try {
    await decideRequest(req, 'approved');
  } catch (e) {
    console.error("支払い承認エラー:", e);
    notice('error', '承認できませんでした', settlementErrorMessage(e));
  } finally { acting.value = false; }
};

// 🌟 支払いの承認リクエストを「拒否」＝未払いに戻して相手へ通知（相手は再リクエスト可）
//    双方向のまとめ精算は、相手がその場で完了にした逆方向の取引も一緒に戻す（サーバー側で取引から集める）。
const rejectTx = (req) => {
  const counterIds = Array.isArray(req.counterTransactionIds) ? req.counterTransactionIds : [];
  const confirmText = counterIds.length
    ? 'このまとめ精算は未払いに戻り、相手に通知が届きます（相手が受け取った分も含め、双方向すべてが未払いに戻ります）。'
    : 'この精算は未払いに戻り、相手に通知が届きます（相手は再度お支払い手続きができます）。';
  // 連打防止は確認モーダル側（doConfirm）が acting で行うので、ここでは見ない（見ると自分で止まってしまう）
  askConfirm('支払いを拒否しますか？', confirmText, async () => {
    try {
      await decideRequest(req, 'rejected');
    } catch (e) {
      console.error("支払い拒否エラー:", e);
      notice('error', '拒否できませんでした', settlementErrorMessage(e));
    }
  });
};

// 🌟 「決済を未精算に戻す」リクエストを承認＝自分が当事者の取引を未精算へ戻す
const approveRestore = async (req) => {
  if (acting.value) return; // 🌟 連打で承認通知が重複するのを防ぐ
  acting.value = true;
  try {
    const myUid = auth.currentUser?.uid;
    const reserved = await reservedTransactionFor(req.transactionIds || []);
    if (reserved) {
      notice('info', 'まとめて精算で確定した支払いです', 'この支払いだけを未精算には戻せません。イベントのまとめて精算から記録を確認してください。');
      return;
    }
    let changed = 0;
    for (const tid of (req.transactionIds || [])) {
      let d = null;
      try {
        const t = await getDoc(doc(db, "transactions", tid));
        if (t.exists()) d = t.data();
      } catch (e) {
        if (e?.code !== 'permission-denied') throw e; // すでに無い取引は「権限なし」で返る
      }
      if (d && (d.paidById === myUid || d.paidToId === myUid)) {
        // 未精算に戻すので、まとめ精算の内訳（相殺の記録）も消す。
        // こちらは双方が合意した戻しなので、確認の印は付けない（UNPAID_PATCH が消す）。
        await updateDoc(doc(db, "transactions", tid), { ...UNPAID_PATCH });
        changed += 1;
      }
    }
    // 1件も戻せていないのに「承認されました」と相手へ知らせない
    if (!changed) {
      notice('error', '未精算に戻せませんでした', '対象の支払いが見つかりません。編集か削除をされた可能性があります。');
      return;
    }
    let myName = auth.currentUser?.displayName || 'メンバー';
    try { const md = await getDoc(doc(db, "users", myUid)); if (md.exists() && md.data().name) myName = md.data().name; } catch (e) {}
    await addDoc(collection(db, "notifications"), {
      toUserId: req.fromUserId, type: 'settlement_restore_approved',
      eventId: req.eventId || null, eventName: req.eventName || '', itemName: req.itemName || '',
      fromUserId: myUid, fromUserName: myName, isRead: false, createdAt: serverTimestamp(),
    });
    // 🌟 共有ゴミ箱の控えを確定（復元完了なので消す）
    if (req.trashId) { try { await deleteDoc(doc(db, "trash", req.trashId)); } catch (e) {} }
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
  } catch (e) { console.error("復元承認エラー:", e); notice('error', '未精算に戻せませんでした', failureReason(e)); } finally { acting.value = false; }
};

// 🌟 「決済を未精算に戻す」リクエストを拒否＝完了のまま・依頼者へ通知
const rejectRestore = (req) => {
  askConfirm('未精算に戻すのを拒否しますか？', `「${req.itemName || ''}」は完了のままになります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      let myName = auth.currentUser?.displayName || 'メンバー';
      try { const md = await getDoc(doc(db, "users", myUid)); if (md.exists() && md.data().name) myName = md.data().name; } catch (e) {}
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'settlement_restore_rejected',
        trashId: req.trashId || null, transactionIds: req.transactionIds || [],
        historyId: req.historyId || null, amount: req.amount || 0,
        eventId: req.eventId || null, eventName: req.eventName || '', itemName: req.itemName || '',
        fromUserId: myUid, fromUserName: myName, userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      // 🌟 共有ゴミ箱の控えを「保留」からゴミ箱に戻す（完了のまま）
      if (req.trashId) { try { await updateDoc(doc(db, "trash", req.trashId), { status: 'trashed' }); } catch (e) {} }
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("復元拒否エラー:", e); notice('error', '拒否できませんでした', failureReason(e)); }
  }, { withReason: true });
};

// 🌟 復元の確認「正しい」＝復元を確定（ゴミ箱の控えを消す）
const confirmRestoreOk = async (req) => {
  try {
    if (req.trashId) { try { await deleteDoc(doc(db, "trash", req.trashId)); } catch (e) {} }
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
  } catch (e) { console.error("復元確認エラー:", e); notice('error', '返事を保存できませんでした', failureReason(e)); }
};

// 🌟 復元の確認「正しくない」＝復元された取引・履歴を消してゴミ箱に差し戻し、復元した人へ通知
const confirmRestoreNg = (req) => {
  askConfirm('「正しくない」を選びますか？', `「${req.itemName || ''}」を削除した状態に戻します。相手に通知が届きます。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      if (!req.trashId) { await updateDoc(doc(db, "notifications", req.id), { isRead: true }); return; }
      const t = await getDoc(doc(db, "trash", req.trashId));
      if (t.exists()) {
        const d = t.data();
        // 復元で作り直された取引・履歴を削除して元のゴミ箱状態に戻す
        for (const tid of (d.restoredTransactionIds || [])) {
          try { await deleteDoc(doc(db, "transactions", tid)); } catch (e) {}
        }
        if (d.eventId && d.restoredHistoryId) {
          try { await deleteDoc(doc(db, "events", d.eventId, "history", d.restoredHistoryId)); } catch (e) {}
        }
        if (d.eventId) {
          try { await updateDoc(doc(db, "events", d.eventId), { totalAmount: increment(-(Number(d.amount) || 0)) }); } catch (e) {}
        }
        await updateDoc(doc(db, "trash", req.trashId), {
          status: 'trashed', restoredHistoryId: null, restoredTransactionIds: [], restoredBy: null,
        });
        // 復元した人へ「差し戻しました」通知
        await addDoc(collection(db, "notifications"), {
          toUserId: d.restoredBy || req.fromUserId, type: 'restore_reverted',
          trashId: req.trashId,
          eventId: d.eventId || null, eventName: d.eventName || '',
          itemName: d.itemName || '', amount: Number(d.amount) || 0,
          fromUserId: myUid, fromUserName: await getMyName(),
          userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
        });
      }
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("復元差し戻しエラー:", e); notice('error', '削除した状態に戻せませんでした', failureReason(e)); }
  }, { withReason: true });
};

// 🌟 「〇〇さんが抜けました」に「正しくない」＝削除した人へ再確認を促す通知
const rejectEventLeft = (req) => {
  askConfirm('「正しくない」を選びますか？', `${senderName(req)}さんに「削除が正しいか再確認してください」と通知します。相手が認めれば元に戻ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_left_rejected',
        trashId: req.trashId || null,
        eventId: req.eventId || null, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("退出の差し戻し通知エラー:", e); notice('error', '送れませんでした', failureReason(e)); }
  }, { withReason: true });
};

// 🌟 「〇〇さんが復元しました（戻ってきました）」に「正しくない」＝イベントを実際にゴミ箱へ戻す
const rejectEventRestore = (req) => {
  askConfirm('「正しくない」を選びますか？', `イベント「${req.eventName || ''}」を${senderName(req)}さんの画面から再び非表示にします。相手に通知が届きます。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      // 復元した人の画面から再び非表示に（本人のゴミ箱側は自己修復で trashed に戻る）
      if (req.eventId && req.fromUserId) {
        try { await updateDoc(doc(db, "events", req.eventId), { hiddenBy: arrayUnion(req.fromUserId) }); } catch (e) {}
      }
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_restore_rejected',
        eventId: req.eventId || null, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("復帰拒否の通知エラー:", e); notice('error', '非表示にできませんでした', failureReason(e)); }
  }, { withReason: true });
};

// ==========================================
// 🌟 「正しい／正しくない」判断ループの共通処理
//    差し戻された側も再び判断でき、決着がつくまで交互に確認が続く
// ==========================================

// 通知から対象のゴミ箱の控えを特定する（古い通知に trashId が無くても、内容から探し出す）
const resolveTrashDoc = async (req) => {
  if (req.trashId) {
    try {
      const t = await getDoc(doc(db, "trash", req.trashId));
      if (t.exists()) return { id: t.id, data: t.data() };
    } catch (e) {}
  }
  // フォールバック：自分が当事者の控えから、イベント・品名・金額が一致するものを探す
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  let snap;
  try {
    snap = await getDocs(query(collection(db, 'trash'), where('participants', 'array-contains', uid)));
  } catch (e) { return null; }
  // つながらないときも0件で返る。「控えが見つかりませんでした」とは言い切れない
  if (isUnknownEmpty(snap)) throw new Error('通信できていないため、控えを確かめられません。つながってから、もう一度お試しください。');
  const cands = snap.docs
    .map(d => ({ id: d.id, data: d.data() }))
    .filter(x => (!req.eventId || x.data.eventId === req.eventId)
      && (!req.itemName || x.data.itemName === req.itemName)
      && (req.amount == null || Number(x.data.amount) === Number(req.amount)))
    .sort((a, b) => (b.data.trashedAt?.seconds || 0) - (a.data.trashedAt?.seconds || 0));
  return cands[0] || null;
};

// 共有ゴミ箱の控えから支払いを復元し、相手へ「正しいですか？」を送る
const restorePaymentFromTrash = async (req) => {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  const found = await resolveTrashDoc(req);
  if (!found) return false;
  const trashId = found.id;
  const d = found.data;
  if (d.status === 'restored') return true; // すでに復元済み
  // まとめて精算した取引は作り直せない決まり。途中で止まると一部だけ戻るので、先に確かめる
  if ((d.transactionSnapshots || []).some((tx) => tx.settlementBatch || tx.eventSettlementPlanId)) {
    throw new Error('ほかの支払いと一緒に精算したため、元に戻せません。必要なら、支払いをもう一度追加してください。');
  }
  const newTxIds = [];
  for (const tx of (d.transactionSnapshots || [])) {
    const ref = await addDoc(collection(db, 'transactions'), { ...tx, createdAt: serverTimestamp() });
    newTxIds.push(ref.id);
  }
  const hs = d.historySnapshot || {};
  const histRef = await addDoc(collection(db, 'events', d.eventId, 'history'), {
    ...hs, transactionIds: newTxIds, status: 'unpaid', timestamp: serverTimestamp(),
  });
  await updateDoc(doc(db, 'events', d.eventId), { totalAmount: increment(Number(d.amount) || 0) });
  await updateDoc(doc(db, 'trash', trashId), {
    status: 'restored', restoredBy: uid,
    restoredHistoryId: histRef.id, restoredTransactionIds: newTxIds, restoredAt: serverTimestamp(),
  });
  const name = await getMyName();
  for (const pUid of (d.participants || [])) {
    if (pUid === uid) continue;
    await addDoc(collection(db, 'notifications'), {
      toUserId: pUid, type: 'restore_check', trashId,
      eventId: d.eventId || null, eventName: d.eventName || '',
      itemName: d.itemName || '支払い', amount: Number(d.amount) || 0,
      fromUserId: uid, fromUserName: name, isRead: false, createdAt: serverTimestamp(),
    });
  }
  return true;
};

// イベントに戻る（hiddenBy解除＋自分の控えを確認待ちに＋参加者へ「正しいですか？」）
const restoreEventAgain = async (req) => {
  const uid = auth.currentUser?.uid;
  if (!uid || !req.eventId) return;
  await updateDoc(doc(db, 'events', req.eventId), { hiddenBy: arrayRemove(uid) });
  try {
    if (req.trashId) {
      await updateDoc(doc(db, 'users', uid, 'trash', req.trashId), { status: 'restored', restoredBy: uid, restoredAt: serverTimestamp() });
    } else {
      const snap = await getDocs(query(collection(db, 'users', uid, 'trash'), where('eventId', '==', req.eventId)));
      for (const dd of snap.docs) { await updateDoc(dd.ref, { status: 'restored', restoredBy: uid, restoredAt: serverTimestamp() }); }
    }
  } catch (e) {}
  const name = await getMyName();
  try {
    const ev = await getDoc(doc(db, 'events', req.eventId));
    const parts = ev.exists() ? (ev.data().participants || []) : [];
    for (const pUid of parts) {
      if (pUid === uid) continue;
      await addDoc(collection(db, 'notifications'), {
        toUserId: pUid, type: 'event_restored',
        eventId: req.eventId, eventName: req.eventName || '',
        fromUserId: uid, fromUserName: name, isRead: false, createdAt: serverTimestamp(),
      });
    }
  } catch (e) {}
};

// --- 支払い削除の判断ループ ---
// 「削除は正しくない」と返す（削除された側）
const rejectPaymentDelete = (req) => {
  askConfirm('「正しくない」を選びますか？', `${senderName(req)}さんに「この削除は正しくない」と伝えます。相手が認めると元に戻ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'payment_delete_rejected',
        trashId: req.trashId || null,
        eventId: req.eventId || null, eventName: req.eventName || '',
        itemName: req.itemName || '', amount: Number(req.amount) || 0,
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', '相手に伝えました', `${senderName(req)}さんに「削除は正しくない」と伝えました。相手の判断をお待ちください。`);
    } catch (e) {
      console.error("削除への異議通知エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// 相手の「削除は正しくない」を認める＝ゴミ箱から元に戻す（削除した側）
const acceptDeleteRejection = (req) => {
  askConfirm('削除をやめて元に戻しますか？', `「${req.itemName || ''}」を元に戻し、相手に「正しいですか？」の確認を送ります。`, async () => {
    try {
      const ok = await restorePaymentFromTrash(req);
      if (!ok) {
        notice('error', '元に戻せませんでした', '控えが見つかりませんでした（自動で片付いた可能性があります）。マイページの「元に戻す」を確認してください。');
        return; // 通知は残す
      }
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', '元に戻しました', '元に戻し、相手に「正しいですか？」の確認を送りました。');
    } catch (e) {
      console.error("削除取り消しエラー:", e);
      notice('error', '元に戻せませんでした', serverReason(e));
    }
  });
};

// 「いや、削除で正しい」と再主張（削除した側）→ 相手にまた判断が飛ぶ
const reassertDelete = (req) => {
  askConfirm('削除を続けますか？', `${senderName(req)}さんに、もう一度「削除は正しい」と確認を送ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'payment_deleted',
        trashId: req.trashId || null,
        eventId: req.eventId || null, eventName: req.eventName || '',
        itemName: req.itemName || '', amount: Number(req.amount) || 0,
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) {
      console.error("削除の再主張エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// 差し戻し（restore_reverted）に「正しくない」＝もう一度元に戻す
const reRestorePayment = (req) => {
  askConfirm('もう一度元に戻しますか？', `「${req.itemName || ''}」を再び復元し、相手に「正しいですか？」の確認を送ります。`, async () => {
    try {
      const ok = await restorePaymentFromTrash(req);
      if (!ok) {
        notice('error', '復元できませんでした', '控えが見つかりませんでした。イベント一覧の「非表示にしたイベント」を確認してください。');
        return; // 通知は残す
      }
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', '元に戻しました', '再び復元し、相手に「正しいですか？」の確認を送りました。');
    } catch (e) {
      console.error("再復元エラー:", e);
      notice('error', '元に戻せませんでした', serverReason(e));
    }
  });
};

// --- イベントの判断ループ ---
// 相手の「退出は正しくない」を認める＝イベントに戻る（削除した側）
const acceptLeftRejection = (req) => {
  askConfirm('イベントに戻りますか？', `イベント「${req.eventName || ''}」を一覧に戻し、参加者に「正しいですか？」の確認を送ります。`, async () => {
    try {
      await restoreEventAgain(req);
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', 'イベントに戻りました', '参加者に「正しいですか？」の確認を送りました。');
    } catch (e) {
      console.error("イベント復帰エラー:", e);
      notice('error', '一覧に戻せませんでした', failureReason(e));
    }
  });
};

// 「いや、抜けるで正しい」と再主張（削除した側）→ 相手にまた判断が飛ぶ
const reassertLeft = (req) => {
  askConfirm('削除（退出）を続けますか？', `${senderName(req)}さんに、もう一度「退出は正しい」と確認を送ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_left_check',
        trashId: req.trashId || null,
        eventId: req.eventId || null, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    } catch (e) { console.error("退出の再主張エラー:", e); notice('error', '送れませんでした', failureReason(e)); }
  }, { withReason: true });
};

// 復帰の差し戻し（event_restore_rejected）に「正しくない」＝もう一度復帰
const reRestoreEvent = (req) => {
  askConfirm('もう一度復帰しますか？', `イベント「${req.eventName || ''}」に再び戻り、参加者に「正しいですか？」の確認を送ります。`, async () => {
    try {
      await restoreEventAgain(req);
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', '復帰しました', 'イベントに戻り、参加者に「正しいですか？」の確認を送りました。');
    } catch (e) {
      console.error("再復帰エラー:", e);
      notice('error', '一覧に戻せませんでした', failureReason(e));
    }
  });
};

// --- 未精算戻しの判断ループ ---
// 拒否（settlement_restore_rejected）に「正しくない」＝もう一度依頼を送る
const reRequestRestore = async (req) => {
  try {
    const reserved = await reservedTransactionFor(req.transactionIds || []);
    if (reserved) {
      notice('info', 'まとめて精算で確定した支払いです', 'この支払いだけを未精算には戻せません。イベントのまとめて精算から記録を確認してください。');
      return;
    }
  } catch (error) {
    console.error('まとめて精算状態の確認エラー:', error);
    notice('error', '状態を確認できませんでした', '画面を開き直して、もう一度お試しください。');
    return;
  }
  askConfirm('もう一度依頼しますか？', `「${req.itemName || ''}」を未精算に戻す依頼を、もう一度 ${senderName(req)}さんに送ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      const found = await resolveTrashDoc(req); // 古い通知で trashId が無くても控えを探す
      if (found) { try { await updateDoc(doc(db, "trash", found.id), { status: 'pending' }); } catch (e) {} }
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'settlement_restore_request',
        trashId: found ? found.id : (req.trashId || null),
        eventId: req.eventId || null, eventName: req.eventName || '',
        historyId: req.historyId || null, itemName: req.itemName || '決済',
        amount: req.amount || 0, transactionIds: req.transactionIds || [],
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      notice('success', '依頼を送りました', `${senderName(req)}さんに、もう一度依頼を送りました。`);
    } catch (e) {
      console.error("再依頼エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// --- フレンド削除の判断ループ ---
// 「削除は正しくない」＝もう一度フレンド申請を送る（相手が承認すればフレンドに戻る）
const reRequestFriend = (req) => {
  askConfirm('もう一度フレンド申請を送りますか？', `${senderName(req)}さんにフレンド申請を送ります。承認されるとまたフレンドに戻ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      const otherUid = req.fromUserId;
      if (!myUid || !otherUid) return;
      // すでにフレンドに戻っているときは送らない
      const already = await getDoc(doc(db, "users", myUid, "friends", otherUid));
      if (already.exists()) {
        await updateDoc(doc(db, "notifications", req.id), { isRead: true });
        showToast(`${senderName(req)}さんとはすでにフレンドです`);
        return;
      }
      // 相手からの申請がすでに届いているときは、そちらを承認してもらう
      if (friendReqs.value.some((r) => r.formId === otherUid && r.status === 'pending')) {
        await updateDoc(doc(db, "notifications", req.id), { isRead: true });
        showToast(`${senderName(req)}さんから申請が届いています。お知らせから承認できます`);
        return;
      }
      // 二重申請ガード：自分から相手への申請が残っていれば重ねて送らない
      const sent = await getDocs(query(collection(db, "friendRequests"), where("formId", "==", myUid), where("toId", "==", otherUid)));
      if (sent.docs.some((d) => (d.data().status || 'pending') === 'pending')) {
        await updateDoc(doc(db, "notifications", req.id), { isRead: true });
        showToast('すでにフレンド申請中です。相手の承認をお待ちください');
        return;
      }
      const myName = await getMyName();
      let myPhoto = '';
      try { const md = await getDoc(doc(db, "users", myUid)); if (md.exists()) myPhoto = md.data().photo || md.data().photoURL || ''; } catch (e) {}
      const note = 'フレンドを再度申請しています。';
      await addDoc(collection(db, "friendRequests"), {
        toId: otherUid, toName: senderName(req),
        formId: myUid, formName: myName, formPhoto: myPhoto,
        userMessage: reason ? `${note}\n${reason}` : note,
        status: 'pending', createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      showToast(`${senderName(req)}さんにフレンド申請を送りました`);
    } catch (e) {
      console.error("フレンド再申請エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// --- イベントから外されたときの判断ループ ---
// 同じイベントの参加リクエストが処理待ちかどうか（自分に届いた「外しました」の控えに印を残している）
const hasPendingRejoin = async (eventId) => {
  const uid = auth.currentUser?.uid;
  if (!uid || !eventId) return false;
  try {
    const snap = await getDocs(query(
      collection(db, "notifications"),
      where("toUserId", "==", uid),
      where("type", "==", 'event_member_removed'),
    ));
    return snap.docs.some((d) => d.data().eventId === eventId && !!d.data().rejoinRequestedAt);
  } catch (e) { return false; }
};

// 参加リクエストの結果（承認/拒否）を確認したら印を消す＝また送れるようにする
const clearRejoinMark = async (eventId) => {
  const uid = auth.currentUser?.uid;
  if (!uid || !eventId) return;
  try {
    const snap = await getDocs(query(
      collection(db, "notifications"),
      where("toUserId", "==", uid),
      where("type", "==", 'event_member_removed'),
    ));
    for (const d of snap.docs) {
      if (d.data().eventId === eventId && d.data().rejoinRequestedAt) {
        try { await updateDoc(d.ref, { rejoinRequestedAt: null }); } catch (e) {}
      }
    }
  } catch (e) {}
};

// 「外されたのは正しくない」＝外した人へ参加のリクエストを送る
const requestEventRejoin = (req) => {
  askConfirm('イベントに戻りたいと伝えますか？', `${senderName(req)}さんに、イベント「${req.eventName || ''}」に参加したいとリクエストを送ります。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      if (!myUid || !req.eventId || !req.fromUserId) {
        // 送り先が分からないお知らせは既読にせず残す（あとで「正しい」を選べるように）
        notice('error', '送れませんでした', 'このお知らせにはイベントの情報がありません。相手に直接お伝えください。');
        return;
      }
      // 二重申請ガード：同じイベントで結果待ちのリクエストがあれば重ねて送らない
      if (await hasPendingRejoin(req.eventId)) {
        await updateDoc(doc(db, "notifications", req.id), { isRead: true });
        showToast('すでにリクエスト中です。相手の判断をお待ちください');
        return;
      }
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_rejoin_request',
        eventId: req.eventId, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      // 送った印を自分の控えに残す（結果が届くまで重ねて送らないため）
      await updateDoc(doc(db, "notifications", req.id), { isRead: true, rejoinRequestedAt: serverTimestamp() });
      showToast(`${senderName(req)}さんに参加のリクエストを送りました`);
    } catch (e) {
      console.error("参加リクエストの送信エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// 🌟 参加リクエストを承認＝その人をイベントの参加者に戻し、本人と既存メンバーへお知らせ
const approveRejoin = async (req) => {
  if (acting.value) return; // 🌟 連打で参加のお知らせが重複するのを防ぐ
  acting.value = true;
  try {
    const myUid = auth.currentUser?.uid;
    const memberUid = req.fromUserId;
    if (myUid && memberUid && req.eventId) {
      let existing = [];
      let evName = req.eventName || '';
      try {
        const ev = await getDoc(doc(db, "events", req.eventId));
        if (ev.exists()) { existing = ev.data().participants || []; evName = ev.data().name || evName; }
      } catch (e) {}
      if (!existing.includes(memberUid)) {
        await updateDoc(doc(db, "events", req.eventId), { participants: arrayUnion(memberUid) });
      }
      const myName = await getMyName();
      // 本人へ「戻れました」のお知らせ
      await addDoc(collection(db, "notifications"), {
        toUserId: memberUid, type: 'event_rejoin_approved',
        eventId: req.eventId, eventName: evName,
        fromUserId: myUid, fromUserName: myName,
        isRead: false, createdAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    showToast(`${senderName(req)}さんをイベントに戻しました`);
  } catch (e) {
    console.error("参加リクエストの承認エラー:", e);
    notice('error', 'エラー', 'イベントに戻せませんでした。もう一度お試しください。');
  } finally { acting.value = false; }
};

// 🌟 参加リクエストを拒否＝イベントはそのまま・本人へ理由つきで通知
const rejectRejoin = (req) => {
  askConfirm('参加のリクエストを拒否しますか？', `${senderName(req)}さんはイベント「${req.eventName || ''}」に戻れません。相手に通知が届きます。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_rejoin_rejected',
        eventId: req.eventId || null, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      showToast(`${senderName(req)}さんに拒否を伝えました`);
    } catch (e) {
      console.error("参加リクエストの拒否エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// --- 鍵付きイベント（承認制）への参加リクエスト ---
// 🌟 参加リクエストを承認＝その人を参加者に追加し、本人と既存メンバーへお知らせ
const approveJoin = async (req) => {
  if (acting.value) return; // 🌟 連打で参加のお知らせが重複するのを防ぐ
  acting.value = true;
  try {
    const myUid = auth.currentUser?.uid;
    const memberUid = req.fromUserId;
    if (myUid && memberUid && req.eventId) {
      let existing = [];
      let evName = req.eventName || '';
      try {
        const ev = await getDoc(doc(db, "events", req.eventId));
        if (ev.exists()) { existing = ev.data().participants || []; evName = ev.data().name || evName; }
      } catch (e) {}
      if (!existing.includes(memberUid)) {
        await updateDoc(doc(db, "events", req.eventId), { participants: arrayUnion(memberUid) });
      }
      const myName = await getMyName();
      // 本人へ「参加できました」のお知らせ
      await addDoc(collection(db, "notifications"), {
        toUserId: memberUid, type: 'event_join_approved',
        eventId: req.eventId, eventName: evName,
        fromUserId: myUid, fromUserName: myName,
        isRead: false, createdAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, "notifications", req.id), { isRead: true });
    showToast(`${senderName(req)}さんをイベントに追加しました`);
  } catch (e) {
    console.error("参加リクエストの承認エラー:", e);
    notice('error', 'エラー', 'イベントに追加できませんでした。もう一度お試しください。');
  } finally { acting.value = false; }
};

// 🌟 参加リクエストを拒否＝参加者は変えず、本人へ理由つきで通知
const rejectJoin = (req) => {
  askConfirm('参加のリクエストを拒否しますか？', `${senderName(req)}さんはイベント「${req.eventName || ''}」に参加できません。相手に通知が届きます。`, async (reason) => {
    try {
      const myUid = auth.currentUser?.uid;
      await addDoc(collection(db, "notifications"), {
        toUserId: req.fromUserId, type: 'event_join_rejected',
        eventId: req.eventId || null, eventName: req.eventName || '',
        fromUserId: myUid, fromUserName: await getMyName(),
        userMessage: reason || null,
        isRead: false, createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "notifications", req.id), { isRead: true });
      showToast(`${senderName(req)}さんに拒否を伝えました`);
    } catch (e) {
      console.error("参加リクエストの拒否エラー:", e);
      notice('error', '送れませんでした', failureReason(e));
    }
  }, { withReason: true });
};

// ==========================================
// 🌟 「正しい／正しくない」で判断する通知タイプと振り分け
// ==========================================
const JUDGE_TYPES = [
  'payment_deleted', 'payment_delete_rejected', 'restore_check', 'restore_reverted',
  'event_left_check', 'event_left_rejected', 'event_restored', 'event_restore_rejected',
  'settlement_restore_rejected', 'friend_removed', 'event_member_removed',
];
const isJudgeType = (t) => JUDGE_TYPES.includes(t);

// 「正しい」＝相手の主張・現状を受け入れる
const judgeOk = (req) => {
  switch (req.type) {
    case 'restore_check': return confirmRestoreOk(req);         // 復元を確定
    case 'payment_delete_rejected': return acceptDeleteRejection(req); // 削除をやめて元に戻す
    case 'event_left_rejected': return acceptLeftRejection(req);       // イベントに戻る
    default: return dismissNotif(req);                           // 受け入れて既読
  }
};

// 「正しくない」＝異議・再主張（相手にまた判断が飛ぶ）
const judgeNg = (req) => {
  switch (req.type) {
    case 'payment_deleted': return rejectPaymentDelete(req);
    case 'payment_delete_rejected': return reassertDelete(req);
    case 'restore_check': return confirmRestoreNg(req);
    case 'restore_reverted': return reRestorePayment(req);
    case 'event_left_check': return rejectEventLeft(req);
    case 'event_left_rejected': return reassertLeft(req);
    case 'event_restored': return rejectEventRestore(req);
    case 'event_restore_rejected': return reRestoreEvent(req);
    case 'settlement_restore_rejected': return reRequestRestore(req);
    case 'friend_removed': return reRequestFriend(req);              // もう一度フレンド申請
    case 'event_member_removed': return requestEventRejoin(req);     // 参加のリクエスト
  }
};

const acceptRequest = async (request) => {
  if (!request.id || !request.formId) return;
  if (acting.value) return; // 🌟 連打でフレンド承認・履歴が重複するのを防ぐ
  acting.value = true;
  const myUid = auth.currentUser.uid;
  const friendUid = request.formId;

  try {
    // 🌟 2026-10-17 変更。承認はサーバー側（acceptFriendRequest）で行う。
    //    申請を受け取った人だけが承認でき、相手の一覧への書き込みも画面からはしない。
    //    両者の一覧・「フレンドになりました」のお知らせ・申請の削除はサーバー側で1回にまとめて書く。
    const accept = httpsCallable(functions, 'acceptFriendRequest');
    const res = await accept({ requestId: request.id });
    const myName = res?.data?.myName || await getMyName();

    await logApprovalBoth({ myUid, myName, otherUid: friendUid, otherName: request.formName, kind: 'friend', outcome: 'approved' });
    showToast(`${request.formName}さんとフレンドになりました`);
  } catch (error) {
    console.error("承認エラー:", error);
    showToast('承認できませんでした。時間をおいて、もう一度お試しください');
  } finally {
    acting.value = false;
  }
};

const props = defineProps({ isStatic: { type: Boolean, default: false } });
const showModal = ref(false);
const open = () => { showModal.value = true; };
defineExpose({ open });
// ゲストのお試し案内から開けるようにする（ヘルプのツアーと同じ合図の作り）
// 案内が終わったら、開いたままのお知らせを閉じる（次の手順へ戻れるように）
const closeByGuide = () => { showModal.value = false; };
onMounted(() => {
  window.addEventListener('settlo:open-notifications', open);
  window.addEventListener(CLOSE_OVERLAYS_EVENT, closeByGuide);
});
onUnmounted(() => {
  window.removeEventListener('settlo:open-notifications', open);
  window.removeEventListener(CLOSE_OVERLAYS_EVENT, closeByGuide);
});
</script>

<style scoped>
.notification-wrapper.static-mode {
  height: 100vh;
  background-color: var(--c-surface);
}
.static-notification-panel {
  padding: 20px 20px 0;
  background-color: var(--c-surface);
  height: 100%;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}
.sidebar-title {
  font-size: 18px; font-weight: var(--fw-bold); margin-bottom: 16px;
  color: var(--c-ink);
}

/* ベルアイコン（押す面は44px以上・アイコン自体は24pxのまま） */
.icon-btn {
  width: 44px; height: 44px;
  position: relative; display: flex;
  align-items: center; justify-content: center;
  color: var(--c-text);
}
.icon-btn:active { transform: scale(0.9); }
/* 押す面を広げたぶん、バッジはアイコンの角に戻す */
.icon-btn :deep(.notif-badge) { top: 6px; right: 6px; }

/* モーダル */
.modal-overlay {
  position: fixed; inset: 0;
  background-color: var(--c-overlay);
  z-index: 9000; /* ヘッダー(1000)より上・確認用BaseModal(99999)より下に置き、確認が前面に出るように */
  display: flex; justify-content: center; align-items: center;
  padding: 20px;
}
.modal-window {
  width: 100%;
  max-width: 360px;
  max-height: 78vh;
  background-color: var(--c-surface);
  border-radius: var(--r-xl);
  padding: 22px;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-pop);
}
.modal-title {
  font-size: 18px; font-weight: var(--fw-bold); margin-bottom: 16px;
  color: var(--c-ink); text-align: center;
  flex-shrink: 0;
}

.notification-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px 2px 6px;
  scrollbar-width: none;
}
.notification-list::-webkit-scrollbar { display: none; }

/* 通知カード（左アクセント） */
.notif-item {
  background: var(--c-surface-2);
  border-radius: var(--r-md);
  border-left: 3px solid var(--c-line-bold);
  padding: 13px 15px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--c-text);
  flex-shrink: 0;
}
.notif-item--pay { border-left-color: var(--c-pay); }
.notif-item--friend { border-left-color: var(--c-brand); }
.notif-item--reject { border-left-color: var(--c-danger); }
.notif-item--info { border-left-color: var(--c-brand); }

.notif-body { display: flex; flex-direction: column; gap: 8px; }
.notif-body p { font-weight: var(--fw-medium); color: var(--c-ink); }
.notif-sub { font-size: 12px; color: var(--c-text-sub) !important; font-weight: var(--fw-medium); }
.notif-changes { font-size: 12px; color: var(--c-brand-strong, var(--c-brand)) !important; font-weight: var(--fw-bold, 700); background: var(--c-brand-weak); border-radius: 8px; padding: 6px 10px; line-height: 1.5; }
/* 送信者が添えた自由メッセージ（相手の言葉として引用ブロックで見せる） */
.notif-msg { font-size: 13px; color: var(--c-text) !important; font-weight: var(--fw-bold, 700) !important; background: var(--c-surface-2); border-left: 3px solid var(--c-line-strong); border-radius: 8px; padding: 8px 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }
.notif-actions { display: flex; flex-wrap: nowrap; gap: 6px; }

.mini-btn {
  flex: 1 1 0;
  min-width: 0;
  background: var(--c-brand);
  color: #fff;
  padding: 9px 4px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  font-weight: var(--fw-bold);
  white-space: nowrap;
  text-align: center;
  transition: transform 0.12s ease;
}
.mini-btn:active { transform: scale(0.95); }
.mini-btn--ghost {
  background: var(--c-surface);
  color: var(--c-text-sub);
  border: 1px solid var(--c-line-bold);
}

.past-block { margin-top: 10px; border-top: 1px solid var(--c-line); padding-top: 8px; }
.past-toggle { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 4px; border: 0; background: none; cursor: pointer; font-size: 12.5px; color: var(--c-text-sub); }
.past-chevron { transition: transform 0.2s ease; }
.past-chevron.open { transform: rotate(180deg); }
.past-list { display: flex; flex-direction: column; gap: 6px; padding-bottom: 4px; }
.notif-item--past { opacity: 0.72; }
.past-more { margin: 2px 4px 0; font-size: 11px; color: var(--c-text-sub); }
.empty-msg {
  text-align: center; color: var(--c-text-faint); font-size: 14px;
  font-weight: var(--fw-medium); padding: 40px 0;
}

.close-modal-btn {
  margin-top: 16px;
  padding: 13px;
  background: var(--c-surface-2);
  color: var(--c-text-sub);
  border-radius: var(--r-pill);
  font-weight: var(--fw-bold);
  font-size: 15px;
  flex-shrink: 0;
}
.close-modal-btn:active { transform: scale(0.97); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s ease; }
/* 消えかけの覆いは押さえない。アプリを裏に回すなどでアニメが止まっても、
   画面全体が押せなくならないようにする（＋のシートと同じ考え方）。 */
.fade-leave-active, .fade-leave-to { pointer-events: none; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

.past-detail-toggle {
  margin-top: 6px; padding: 4px 10px;
  background: none; border: 1px solid var(--c-line, #e5e7eb); border-radius: 999px;
  font-size: 11px; font-weight: 700; color: var(--c-text-sub, #6b7280); cursor: pointer;
}
.past-detail-toggle:active { background: var(--c-line, #eef2f7); }
.past-detail {
  margin-top: 8px; padding: 10px 12px;
  background: var(--c-surface-2, #f8fafc); border-radius: 10px;
}
.past-detail__rows { margin: 0; }
.past-detail__rows > div { display: flex; gap: 10px; font-size: 12px; line-height: 1.7; }
.past-detail__rows dt { flex: 0 0 auto; width: 4.5em; color: var(--c-text-sub, #6b7280); margin: 0; }
.past-detail__rows dd { margin: 0; min-width: 0; overflow-wrap: anywhere; font-weight: 700; }
.past-detail__note { margin: 8px 0 0; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.past-detail__when { margin: 8px 0 0; font-size: 11px; color: var(--c-text-faint, #94a3b8); }
.past-detail__none { margin: 0; font-size: 12px; color: var(--c-text-sub, #6b7280); }
.past-actions { display: flex; gap: 6px; margin-top: 6px; }
.past-detail-toggle--del { color: var(--c-danger, #c2410c); border-color: var(--c-danger-weak, #fed7aa); }
.past-detail-toggle--del:disabled { opacity: 0.55; cursor: default; }
</style>
