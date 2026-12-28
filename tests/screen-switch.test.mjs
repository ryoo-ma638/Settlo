import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { loadScreen, openApp, settled } from './helpers/screen.mjs';
import { io, resetIo } from './helpers/fake-client.mjs';
import { toastMsg } from '../src/lib/toast.js';

// 同じ種類の画面へ直接移ったとき（イベントA→イベントB、支払い1→支払い2、会話A→会話B）に、
// 表示している中身と、保存先・操作の向きが食い違わないことを確かめる。
const { component: EventDetails } = await loadScreen('views/EventDetails.vue');
const { component: PaymentDetail } = await loadScreen('views/PaymentDetailView.vue');
const { component: Thread } = await loadScreen('views/ThreadView.vue');
const routes = [
  { path: '/', component: { render: () => null } },
  { path: '/event/:id', component: EventDetails },
  { path: '/payment-detail/:id', component: PaymentDetail },
  { path: '/thread/:id', component: Thread },
];

const lunch = { payer: '相手C', payerUid: 'c', itemName: '昼食', amount: 600, status: 'unpaid', transactionIds: ['t-lunch'],
  shares: [{ uid: 'me', name: '自分', amount: 300 }, { uid: 'c', name: '相手C', amount: 300 }] };
const ticket = { payer: '自分', payerUid: 'me', itemName: '切符', amount: 400, status: 'unpaid', transactionIds: ['t-ticket'],
  shares: [{ uid: 'me', name: '自分', amount: 200 }, { uid: 'b', name: '相手B', amount: 200 }] };
const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' }, 'users/c': { name: '相手C' }, 'users/d': { name: '相手D' },
  'events/A': { name: 'イベントA', participants: ['me', 'b'], totalAmount: 400 },
  'events/A/history/h-ticket': ticket,
  'events/B': { name: 'イベントB', participants: ['me', 'c', 'd'], totalAmount: 600 },
  'events/B/history/h-lunch': lunch,
  'transactions/t-ticket': { eventId: 'A', historyId: 'h-ticket', paidById: 'b', paidToId: 'me', amount: 200, status: 'unpaid', itemName: '切符' },
  'transactions/t-lunch': { eventId: 'B', historyId: 'h-lunch', paidById: 'me', paidToId: 'c', amount: 300, status: 'unpaid', itemName: '昼食' },
});
// 会話は2つ。相手Bとの「切符の件」、相手Cとの「昼食の件」
const talks = () => ({
  'threads/talk-b': { participants: ['me', 'b'], participantNames: { me: '自分', b: '相手B' }, subjectLabel: '切符の件' },
  'threads/talk-b/messages/b1': { fromUid: 'b', fromName: '相手B', text: '切符代です', readBy: ['b'] },
  'threads/talk-c': { participants: ['me', 'c'], participantNames: { me: '自分', c: '相手C' }, subjectLabel: '昼食の件' },
  'threads/talk-c/messages/c1': { fromUid: 'c', fromName: '相手C', text: '昼食代です', readBy: ['c'] },
});
const statusOf = (id) => io.docs.get(`transactions/${id}`).status;

let app;
const start = async (path, more = {}) => { resetIo({ ...world(), ...more }); app = await openApp(routes, path); };
// 書き込みを止めた状態で操作を始め、別の画面へ移ってから続きを進める
const leaveWhile = async (operate, to, { fail = null } = {}) => {
  let release;
  io.hold = new Promise((resolve) => { release = resolve; });
  const running = operate();
  await settled();
  await app.go(to);
  io.hold = null;
  io.failOn = fail;
  release();
  await running;
  await settled();
};
afterEach(() => { app?.close(); app = null; toastMsg.value = ''; });

test('イベントAからBへ直接移ると、表示もBになり、支払いはBの参加者で割ってBへ保存する', async () => {
  await start('/event/A');
  assert.equal(app.state().eventData.name, 'イベントA');
  await app.go('/event/B');
  const state = app.state();
  assert.equal(state.eventData.name, 'イベントB');
  await state.addHistory({ amount: 900, payer: '自分', payerUid: 'me', itemName: '夕食', splitType: 'all', items: [] });

  const added = io.writes.filter((w) => w.kind === 'add');
  const history = added.filter((w) => w.path.includes('/history/'));
  assert.deepEqual(history.map((w) => w.path.split('/')[1]), ['B']);
  const debts = added.filter((w) => w.path.startsWith('transactions/')).map((w) => w.data);
  assert.deepEqual(debts.map((t) => [t.eventId, t.eventName, t.paidById, t.amount]), [['B', 'イベントB', 'c', 300], ['B', 'イベントB', 'd', 300]]);
  assert.equal(io.docs.get('events/A').totalAmount, 400);
  assert.equal(io.docs.get('events/B').totalAmount, 1500);
});

test('URLの ? より後ろが変わるだけなら画面を作り直さず、開いた入力画面を残す', async () => {
  await start('/event/A');
  const before = app.screen();
  await app.go('/event/A?addPayment=1');
  assert.equal(app.screen(), before);
  assert.equal(app.state().modals.addPayment, true);
  assert.equal(app.router.currentRoute.value.fullPath, '/event/A');
});

test('別のイベントのお知らせへ移っても、前の画面が「開く明細」の指示を先に消さない', async () => {
  await start('/event/A');
  await app.go('/event/B?history=h-lunch');
  const state = app.state();
  assert.equal(state.eventData.name, 'イベントB');
  assert.equal(state.modals.historyDetail, true);
  assert.equal(state.selectedHistory.id, 'h-lunch');
  assert.equal(app.router.currentRoute.value.fullPath, '/event/B');
});

test('別のイベントの追加画面へ移っても、移った先で入力画面が開く', async () => {
  await start('/event/A');
  await app.go('/event/B?addPayment=1');
  assert.equal(app.state().eventData.name, 'イベントB');
  assert.equal(app.state().modals.addPayment, true);
});

test('書き込みの途中で別のイベントへ移っても、続きの処理は元のイベントのまま進む', async () => {
  await start('/event/A');
  const state = app.state();
  state.deletePayment(state.eventData.history[0]);
  await leaveWhile(() => state.alertState.onConfirm(), '/event/B');
  assert.equal(io.docs.has('events/A/history/h-ticket'), false);
  assert.equal(io.docs.has('events/B/history/h-lunch'), true);
  const notices = io.writes.filter((w) => w.path.startsWith('notifications/')).map((w) => [w.data.toUserId, w.data.eventId]);
  assert.deepEqual(notices, [['b', 'A']]);
});

test('イベントを終える途中で別のイベントへ移っても、終了のお知らせは元のイベントを指す', async () => {
  await start('/event/A', { 'transactions/t-ticket': { ...world()['transactions/t-ticket'], status: 'completed' } });
  const state = app.state();
  await state.handleEndEvent();
  await leaveWhile(() => state.alertState.onConfirm(), '/event/B');
  const notices = io.writes.filter((w) => w.path.startsWith('notifications/')).map((w) => [w.data.toUserId, w.data.eventId]);
  assert.deepEqual(notices, [['b', 'A']]);
});

test('記録の途中で別の画面へ移り、その記録が失敗したら、移った先でも分かるように知らせる', async () => {
  await start('/payment-detail/unpaid-t-lunch');
  const payment = app.state();
  payment.confirmCash();
  await leaveWhile(() => payment.modalState.onConfirm(), '/payment-detail/waiting-t-ticket', { fail: (path) => path === 'transactions/t-lunch' });
  assert.equal(statusOf('t-lunch'), 'unpaid');
  assert.equal(toastMsg.value, '昼食：記録できませんでした');
  app.close();
  toastMsg.value = '';

  await start('/event/A');
  const event = app.state();
  await leaveWhile(() => event.addHistory({ amount: 900, payer: '自分', payerUid: 'me', itemName: '夕食', splitType: 'all', items: [] }), '/event/B', { fail: () => true });
  assert.equal(toastMsg.value, 'イベントA：支払いを保存できませんでした');
});

test('支払いの詳細から別の支払いへ直接移ると、払う・受け取るの向きと対象がそろう', async () => {
  await start('/payment-detail/unpaid-t-lunch');
  const first = app.state();
  assert.deepEqual([first.mode, first.items[0].id], ['pay', 't-lunch']);
  await app.go('/payment-detail/waiting-t-ticket');
  const state = app.state();
  assert.deepEqual([state.mode, state.items.map((i) => i.id)], ['remind', ['t-ticket']]);

  state.confirmCash();
  await state.modalState.onConfirm();
  assert.equal(statusOf('t-ticket'), 'completed');
  assert.equal(statusOf('t-lunch'), 'unpaid', '自分が払う分を、自分で受け取ったことにしている');
  // 離れた画面は、開いたときの支払いのまま変わらない
  assert.deepEqual([first.mode, first.transactionId, first.items[0].id], ['pay', 't-lunch', 't-lunch']);
});

test('会話Aを開いたままBの通知から移ると、表示も送り先も会話Bになる', async () => {
  await start('/thread/talk-b', talks());
  assert.deepEqual([app.state().label, app.state().otherName], ['切符の件', '相手B']);
  await app.go('/thread/talk-c');
  const state = app.state();
  assert.deepEqual([state.label, state.otherName, state.otherUid], ['昼食の件', '相手C', 'c']);
  assert.deepEqual(state.messages.map((m) => m.text), ['昼食代です']);

  state.draft = '明日払います';
  await state.send();
  const sent = io.writes.filter((w) => w.kind === 'add');
  assert.deepEqual(sent.map((w) => [w.path.split('/')[1], w.data.text]), [['talk-c', '明日払います']]);
});

test('会話の読み込みの途中で別の会話へ移っても、お知らせの一言を別の会話へ書かず、離れた会話を既読にしない', async () => {
  await start('/', talks());
  let release;
  io.holdRead = new Promise((resolve) => { release = resolve; });
  await app.go('/thread/talk-b?other=b&seedText=Bからの一言&seedFrom=b');
  await app.go('/thread/talk-c?other=c&seedText=Cからの一言&seedFrom=c');
  io.holdRead = null;
  release();
  await settled();
  const opening = (id) => io.docs.get(`threads/${id}/messages/opening`)?.text;
  assert.deepEqual([opening('talk-b'), opening('talk-c')], ['Bからの一言', 'Cからの一言']);
  assert.equal(io.docs.get('threads/talk-b/messages/opening').fromUid, 'b');
  const cleared = io.writes.filter((w) => 'unread.me' in w.data).map((w) => w.path);
  assert.deepEqual(cleared, ['threads/talk-c'], '見ていない会話の未読の数を消している');
  assert.deepEqual(io.docs.get('threads/talk-c/messages/c1').readBy, ['c', 'me']);
  assert.deepEqual(io.docs.get('threads/talk-b/messages/b1').readBy, ['b'], '見ていない会話を既読にしている');
});

test('イベントの読み込みの途中で別のイベントへ移っても、離れた画面の購読を残さない', async () => {
  await start('/');
  let release;
  io.holdRead = new Promise((resolve) => { release = resolve; });
  await app.go('/event/A');
  await app.go('/event/B');
  io.holdRead = null;
  release();
  await settled();
  assert.equal(app.state().eventData.name, 'イベントB');
  await app.go('/');
  assert.equal(io.listeners.size, 0);
});

test('会話を離れたら、その会話と取引の購読を残さない', async () => {
  await start('/', {
    ...talks(),
    'threads/pay-h-ticket': { type: 'payment', participants: ['me', 'b'], participantNames: {}, transactionIds: ['t-ticket', 't-lunch'], subjectLabel: '切符' },
  });
  await app.go('/thread/pay-h-ticket');
  assert.equal(io.listeners.size, 3); // メッセージと取引2件
  await app.go('/thread/talk-b?other=b&tx=t-ticket');
  assert.equal(io.listeners.size, 2); // メッセージと取引1件
  await app.go('/');
  assert.equal(io.listeners.size, 0);
});
