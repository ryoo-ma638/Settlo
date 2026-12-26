import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { asModule, loadScreen, openApp, settled, press, buttons, textOf } from './helpers/screen.mjs';
import { io, resetIo, deliver } from './helpers/fake-client.mjs';

// イベントの明細で精算のボタンを押したとき、動くのは押した人が進められる1件だけであることを確かめる。
// 明細の部品・イベント詳細・支払いの詳細は本物。イベント詳細は、明細を出している行だけを描く。
// PayPayの入口は、出ているかどうかだけを文字で見る
const payPay = asModule("export default { props: ['mode', 'opponentUid'], render() { return `PayPayの入口:${this.mode}`; } };");
const receipt = await loadScreen('components/ReceiptPaymentModal.vue', { inlineTemplate: true, stubs: { 'PayPayAction.vue': payPay } });
const { component: EventDetails } = await loadScreen('views/EventDetails.vue', {
  part: /<ReceiptPaymentModal[\s\S]*?\/>/, stubs: { 'ReceiptPaymentModal.vue': receipt.url },
});
const { component: PaymentDetail } = await loadScreen('views/PaymentDetailView.vue');
const routes = [
  { path: '/', component: { render: () => null } },
  { path: '/event/:id', component: EventDetails },
  { path: '/payment-detail/:id', component: PaymentDetail },
];

const share = (uid, amount) => ({ uid, name: { me: '自分', b: '相手B', c: '相手C' }[uid], amount });
const tx = (paidById, paidToId, amount, extra = {}) => ({ eventId: 'A', paidById, paidToId, amount, status: 'unpaid', itemName: '記録', ...extra });
const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' }, 'users/c': { name: '相手C' },
  'events/A': { name: 'イベントA', participants: ['me', 'b', 'c'], totalAmount: 0 },
  // 自分と相手Bが、相手Cへ払う
  'events/A/history/food': { payer: '相手C', payerUid: 'c', itemName: '食材', amount: 2000, status: 'unpaid', transactionIds: ['food-me', 'food-b'], shares: [share('me', 1500), share('b', 500)] },
  'transactions/food-me': tx('me', 'c', 1500), 'transactions/food-b': tx('b', 'c', 500),
  // 相手Bと相手Cが、自分へ払う
  'events/A/history/hotel': { payer: '自分', payerUid: 'me', itemName: '宿', amount: 3000, status: 'unpaid', transactionIds: ['hotel-b', 'hotel-c'], shares: [share('me', 1000), share('b', 1000), share('c', 1000)] },
  'transactions/hotel-b': tx('b', 'me', 1000), 'transactions/hotel-c': tx('c', 'me', 1000),
  // 自分は関係しない
  'events/A/history/taxi': { payer: '相手C', payerUid: 'c', itemName: 'タクシー', amount: 800, status: 'unpaid', transactionIds: ['taxi-b'], shares: [share('b', 800)] },
  'transactions/taxi-b': tx('b', 'c', 800),
});

let app;
const open = async (historyId, change = () => {}) => {
  const docs = world();
  change(docs);
  resetIo(docs);
  app = await openApp(routes, `/event/A?history=${historyId}`);
  assert.equal(app.state().modals.historyDetail, true, '明細が開いていない');
};
const statuses = () => Object.fromEntries([...io.docs].filter(([path]) => path.startsWith('transactions/')).map(([path, data]) => [path.split('/')[1], data.status]));
const changed = () => { const start = world(); return Object.fromEntries(Object.entries(statuses()).filter(([id, status]) => status !== start[`transactions/${id}`]?.status)); };
const where = () => app.router.currentRoute.value.fullPath;
// ボタンを押し、確認が出たら「はい」まで進める
const pressThrough = async (label) => {
  press(label);
  const { alertState } = app.state();
  if (alertState?.show && alertState.onConfirm) await alertState.onConfirm();
  await settled();
};
const settleButtons = () => buttons().map((b) => b.label).filter((label) => /記録|精算済みに|さん/.test(label));
afterEach(() => { app?.close(); app = null; });

test('払う側が明細から記録すると、自分の1件だけが相手の確認待ちになり、相手へお知らせが届く', async () => {
  await open('food');
  await pressThrough('支払いを記録する');
  assert.deepEqual(changed(), {}, '明細を押しただけで、ほかの人の分まで動いている');
  assert.equal(where(), '/payment-detail/unpaid-food-me');

  app.state().confirmCash();
  await app.state().modalState.onConfirm();
  assert.deepEqual(changed(), { 'food-me': 'awaiting_approval' });
  const notices = io.writes.filter((w) => w.kind === 'add' && w.data.toUserId).map((w) => [w.data.toUserId, w.data.type]);
  assert.deepEqual(notices, [['c', 'approval_request']]);
});

test('受け取る側は人を選んで進み、選んだ人の分だけが精算済みになる', async () => {
  await open('hotel');
  assert.deepEqual(settleButtons(), ['相手Bさん お支払い待ち ¥1,000', '相手Cさん お支払い待ち ¥1,000']);
  await pressThrough('相手C');
  assert.deepEqual(changed(), {});
  assert.equal(where(), '/payment-detail/waiting-hotel-c');

  app.state().confirmCash();
  await app.state().modalState.onConfirm();
  assert.deepEqual(changed(), { 'hotel-c': 'completed' });
});

test('関係しない人の明細には、精算を進めるボタンを出さない', async () => {
  await open('taxi');
  assert.deepEqual(settleButtons(), []);
  assert.match(textOf(), /あなたが支払う・受け取る分はありません/);
});

test('自分の分が確認待ち・精算済みのときは、もう一度払うボタンを出さない', async () => {
  await open('food', (docs) => { docs['transactions/food-me'].status = 'awaiting_approval'; });
  assert.deepEqual(settleButtons(), []);
  assert.match(textOf(), /相手Cさんの確認を待っています/);
  await pressThrough('申請した内容を見る');
  assert.equal(where(), '/payment-detail/unpaid-food-me');
  app.close();

  await open('food', (docs) => { docs['transactions/food-me'].status = 'completed'; });
  assert.deepEqual(settleButtons(), []);
  assert.match(textOf(), /あなたの分は精算済みです/);
});

test('受け取る側では、精算済みの人は選べず、残りの人だけを選べる', async () => {
  await open('hotel', (docs) => { docs['transactions/hotel-b'].status = 'completed'; });
  assert.deepEqual(settleButtons().map((label) => label.match(/相手[BC]/)?.[0]), ['相手C']);
  assert.match(textOf(), /相手B.*精算済み/);
});

test('相手ごとのまとめ精算で確認待ちの分は、まとめた全体の画面へ進む', async () => {
  const settlementBatch = { id: 'set-1', payerUid: 'b', receiverUid: 'me', role: 'main' };
  await open('hotel', (docs) => { Object.assign(docs['transactions/hotel-b'], { status: 'awaiting_approval', settlementBatch }); });
  await pressThrough('相手B');
  assert.equal(where(), '/payment-detail/waiting-batch-set-1');
  assert.deepEqual(changed(), { 'hotel-b': 'awaiting_approval' }, '開いただけで状態が変わっている');
});

test('イベントのまとめて精算に含まれる分は、個別に進めず案内を出す', async () => {
  await open('food', (docs) => { docs['transactions/food-me'].eventSettlementPlanId = 'plan-1'; });
  await pressThrough('支払いを記録する');
  assert.equal(app.state().alertState.title, 'まとめて精算に含まれています');
  assert.equal(where(), '/event/A');
  assert.deepEqual(changed(), {});
});

test('PayPayの入口は、これから払う・受け取る分が残っているときだけ出す', async () => {
  const entry = () => textOf().match(/PayPayの入口:\w+/)?.[0] || null;
  const cases = [
    ['food', 'food-me', 'PayPayの入口:pay'],
    ['hotel', 'hotel-b', 'PayPayの入口:remind'],
  ];
  for (const [historyId, txId, shown] of cases) {
    const others = (docs) => { if (historyId === 'hotel') docs['transactions/hotel-c'].status = 'completed'; };
    for (const [change, expected] of [
      [{}, shown], [{ status: 'awaiting_approval' }, null], [{ status: 'completed' }, null], [{ eventSettlementPlanId: 'plan-1' }, null],
    ]) {
      await open(historyId, (docs) => { others(docs); Object.assign(docs[`transactions/${txId}`], change); });
      assert.equal(entry(), expected, `${historyId} ${JSON.stringify(change)}`);
      app.close();
    }
  }
});

test('払う側に出す名前は、確認の依頼が届く人にそろえる', async () => {
  await open('food', (docs) => {
    delete docs['events/A/history/food'].payerUid; // 立て替えた人を名前でしか持たない古い記録
    docs['transactions/food-me'].paidToId = 'b';
  });
  assert.match(textOf(), /相手Bさんが確認すると精算済みになります/);
});

test('負担の内訳を持たない古い立て替えでも、自分の1件へ進める', async () => {
  await open('food', (docs) => { delete docs['events/A/history/food'].shares; });
  assert.match(textOf(), /記録するのは、あなたの分 ¥1,500 だけです/);
  await pressThrough('支払いを記録する');
  assert.equal(where(), '/payment-detail/unpaid-food-me');
  assert.deepEqual(changed(), {});
});

test('支払いの記録が1件も無い古い立て替えは、立て替えた人だけが履歴を精算済みにできる', async () => {
  const drop = (id) => (docs) => { for (const t of docs[`events/A/history/${id}`].transactionIds) delete docs[`transactions/${t}`]; };
  await open('hotel', drop('hotel'));
  await pressThrough('精算済みにする');
  assert.equal(io.docs.get('events/A/history/hotel').status, 'completed');
  assert.deepEqual(io.writes.map((w) => w.path), ['events/A/history/hotel']);
  // 間違えたときは戻せる
  app.state().openHistoryDetail(app.state().eventData.history.find((h) => h.id === 'hotel'));
  await settled();
  await pressThrough('未精算に戻す');
  assert.equal(io.docs.get('events/A/history/hotel').status, 'unpaid');
  app.close();

  await open('food', drop('food'));
  assert.deepEqual(settleButtons(), []);
  app.state().markAsCompleted('food');
  assert.equal(app.state().alertState.title, 'まとめて完了にはできません');
});

test('負担の内訳も支払いの記録も無い古い立て替えは、精算済みにすると画面の一覧も精算済みになる', async () => {
  await open('hotel', (docs) => {
    delete docs['events/A/history/hotel'].shares;
    delete docs['transactions/hotel-b']; delete docs['transactions/hotel-c'];
  });
  const shown = () => app.state().eventData.history.find((h) => h.id === 'hotel').status;
  assert.equal(shown(), 'unpaid');
  await pressThrough('精算済みにする');
  assert.equal(shown(), 'completed');
  app.state().openHistoryDetail(app.state().eventData.history.find((h) => h.id === 'hotel'));
  await settled();
  await pressThrough('未精算に戻す');
  assert.equal(shown(), 'unpaid');
});

test('支払いの記録が全部届くまでは「記録が無い」と扱わず、読み込み中と出す', async () => {
  resetIo(world());
  io.onDevice = { transactions: [] };
  app = await openApp(routes, '/event/A?history=hotel');
  assert.match(textOf(), /読み込んでいます/);
  app.state().markAsCompleted('hotel');
  assert.equal(app.state().alertState.title, 'まとめて完了にはできません');
  assert.deepEqual(io.writes, []);

  io.onDevice = null;
  deliver();
  await settled();
  assert.equal(settleButtons().length, 2);
});

test('支払いの画面を開いている間に相手が精算済みにしたら、上書きせずに止める', async () => {
  for (const [path, id] of [['/payment-detail/unpaid-food-me', 'food-me'], ['/payment-detail/waiting-hotel-b', 'hotel-b']]) {
    resetIo(world());
    app = await openApp(routes, path);
    Object.assign(io.docs.get(`transactions/${id}`), { status: 'completed' });
    app.state().confirmCash();
    await app.state().modalState.onConfirm();
    assert.equal(statuses()[id], 'completed');
    assert.deepEqual(io.writes, [], '書き込みかお知らせが出ている');
    assert.match(app.state().modalState.message, /状況が変わっています/);
    app.close();
  }
});

test('まとめて記録する途中で失敗しても、同じ画面からやり直せる', async () => {
  resetIo(world());
  app = await openApp(routes, '/payment-detail/waiting-event-A');
  assert.deepEqual(app.state().items.map((i) => i.id), ['hotel-b', 'hotel-c']);
  io.failOn = (path) => path === 'transactions/hotel-c';
  app.state().confirmCash();
  await app.state().modalState.onConfirm();
  assert.deepEqual(changed(), { 'hotel-b': 'completed' });
  io.failOn = null;
  app.state().confirmCash();
  await app.state().modalState.onConfirm();
  assert.deepEqual(changed(), { 'hotel-b': 'completed', 'hotel-c': 'completed' });
});

test('明細以外から呼ばれても、支払いの記録が残る立て替えを一度に完了にしない', async () => {
  for (const id of ['food', 'hotel', 'taxi']) {
    await open(id);
    app.state().markAsCompleted(id);
    if (app.state().alertState.onConfirm) await app.state().alertState.onConfirm();
    await settled();
    assert.deepEqual([changed(), io.writes], [{}, []], id);
    app.close();
  }
});
