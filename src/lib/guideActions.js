import { isEventSettlementReserved } from './eventSettlementGuard.js';

// お支払いアシスタントの「次にやること」を、購読した取引の配列から組み立てる。
// Firestoreに触れない純粋な部分だけをここに置き、購読は composables/useGuideActions.js が持つ。
//
// イベントのまとめて精算に予約ずみの取引は、ホームや「まとめて」と同じく通常の導線から外す。
// 残したままだと、精算を始めたあとも件数と金額が減らず、
// 押しても操作できない決済の詳細へ着いてしまう。
const yen = (v) => `¥${(Number(v) || 0).toLocaleString()}`;

// 2件以上（相殺に使った逆向きの分も数える）をまとめた精算か
export function isMultiBatch(batch) {
  return !!batch && !!batch.id && (Number(batch.count) || 1) + (Number(batch.counterCount) || 0) > 1;
}

// 自分の承認を待っている用事を、1つの精算につき1つにまとめる。
// 取引ごとに並べると、同じ精算が何行にも分かれ、金額も相殺前のものになる。
export function pendingApprovals(list = []) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if ((item.status || 'unpaid') !== 'awaiting_approval') continue;
    const batch = item.settlementBatch;
    if (!isMultiBatch(batch)) { out.push({ ...item, to: `/payment-detail/waiting-${item.id}` }); continue; }
    if (seen.has(batch.id)) continue;
    seen.add(batch.id);
    out.push({ ...item, amount: Number(batch.net) || 0, to: `/payment-detail/waiting-batch-${batch.id}` });
  }
  return out;
}

export function buildGuideActions(receiveList = [], payList = []) {
  const recv = (Array.isArray(receiveList) ? receiveList : []).filter((i) => !isEventSettlementReserved(i));
  const pay = (Array.isArray(payList) ? payList : []).filter((i) => !isEventSettlementReserved(i));
  const acts = [];
  // ① 相手が支払い済みで、自分の承認待ち（相手を待たせている＝最優先）
  pendingApprovals(recv).forEach((i) => {
    acts.push({ kind: 'approve', text: `${i.name}さんの支払い ${yen(i.amount)} を承認してください`, cta: '承認する', to: i.to });
  });
  // ② 自分の未払い（払う）
  pay.filter((i) => i.status === 'unpaid').forEach((i) => {
    acts.push({ kind: 'pay', text: `${i.name}さんに ${yen(i.amount)} の未払いがあります`, cta: '支払う', to: `/payment-detail/unpaid-${i.id}` });
  });
  // ③ 相手が未払い（催促できる）
  recv.filter((i) => i.status === 'unpaid').forEach((i) => {
    acts.push({ kind: 'remind', text: `${i.name}さんが ${yen(i.amount)} 未払いです`, cta: '催促する', to: `/payment-detail/waiting-${i.id}` });
  });
  return acts;
}
