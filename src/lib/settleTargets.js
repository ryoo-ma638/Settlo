// 立て替え1件の明細から、「自分が進められる精算」を取引1件ずつの行にする。
// ここは純粋な計算だけを置く（Firestore に触れない）。
//
// ■ なぜ1件ずつなのか
// 立て替え1件（history）には、負担する人の数だけ取引（transactions）がぶら下がる。
// 以前は明細のボタン1つでその全部を完了にしていたため、払う側の1人が押すだけで
// ほかの人の分まで精算済みになり、立て替えた人の確認もお知らせも無かった。
// 払う人は自分の1件、受け取る人はだれの分かを選び、支払いの詳細画面で記録する
// （相手の確認・お知らせ・チャットの片付けは、もともとその画面にそろっている）。
import { DONE, PENDING, normalizeStatus } from './eventStatus.js';
import { isEventSettlementReserved, eventSettlementStatusLabel } from './eventSettlementGuard.js';
import { transactionStatus } from './friendHistory.js';
import { payerNameOf, NAME_PLACEHOLDER } from './payerName.js';

const debtorNameOf = (history, participants, uid) =>
  (history.shares || []).find((s) => s && s.uid === uid)?.name
  || participants.find((p) => p && p.id === uid)?.name
  || NAME_PLACEHOLDER;

// 相手ごとのまとめ精算に入っている分は、その全体の画面で確かめる
const pathOf = (t, side, myUid) => {
  const batch = t.settlementBatch;
  if (batch?.id) {
    const pays = batch.payerUid === myUid || (batch.receiverUid !== myUid && side === 'pay');
    return `/payment-detail/${pays ? 'unpaid' : 'waiting'}-batch-${batch.id}`;
  }
  return `/payment-detail/${side === 'pay' ? 'unpaid' : 'waiting'}-${t.id}`;
};

//   history      … 立て替え1件（shares / transactionIds / payer / payerUid）
//   txById       … { 取引ID: 取引 }（このイベントの取引）
//   myUid        … 見ている人
//   participants … イベントの参加者（名前の補いに使う）
export function settleTargetsOf(history, txById = {}, myUid = '', participants = []) {
  if (!history || !myUid) return [];
  return (history.transactionIds || [])
    .map((id) => txById[id])
    .filter((t) => t && (t.paidById === myUid || t.paidToId === myUid))
    .map((t) => {
      const side = t.paidById === myUid ? 'pay' : 'receive';
      const status = normalizeStatus(t.status);
      const reserved = isEventSettlementReserved(t);
      return {
        id: t.id,
        side,
        // 払う側に出すのは、確認の依頼が届く人（取引の受け取る人）の名前
        name: side === 'pay' ? payerNameOf({ ...history, payerUid: t.paidToId }, participants) : debtorNameOf(history, participants, t.paidById),
        amount: Number(t.amount) || 0,
        done: status === DONE,
        pending: status === PENDING,
        reserved, // イベントのまとめて精算に含まれる（個別には進めない）
        label: reserved ? eventSettlementStatusLabel(t) : transactionStatus({ status, type: side }),
        path: pathOf(t, side, myUid),
      };
    });
}
