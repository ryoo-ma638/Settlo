import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { loadScreen, openApp, settled, textOf } from './helpers/screen.mjs';
import { io, resetIo, deliver } from './helpers/fake-client.mjs';

// 「支払い」のタブを、つながらないまま開いたときの表示を確かめる。
// 圏外ではエラーにならず空の結果が返るので、そのまま出すと「¥0」「ありません」になってしまう。
const { component: Money } = await loadScreen('views/MoneyPage.vue', { part: /[\s\S]+/ });
const routes = [{ path: '/payment', component: Money }];
const NOT_LOADED = /支払い状況を読み込めていません。通信できているか確かめて、画面を開き直してください。/;
const NOTHING = /¥|ありません|相手はいません/;

const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' }, 'users/c': { name: '相手C' },
  'transactions/t-pay': { paidById: 'me', paidToId: 'b', amount: 700, status: 'unpaid', itemName: '昼食' },
  'transactions/t-receive': { paidById: 'c', paidToId: 'me', amount: 300, status: 'unpaid', itemName: '切符' },
});
let app;
const start = async (docs, onDevice = null) => {
  resetIo(docs);
  io.onDevice = onDevice;
  app = await openApp(routes, '/payment');
  await settled();
};
const shown = () => textOf(app.root);
const TABS = ['waiting', 'unpaid', 'settle']; // 受け取る側・支払う側・相手ごとの差し引き
const openTab = async (tab) => { app.state().currentTab = tab; await settled(); };
afterEach(() => { app?.close(); app = null; });

test('つながらないまま開いたら、3つのタブのどれでも「¥0」「ありません」と出さない', async () => {
  await start(world(), { transactions: [] });
  for (const tab of TABS) {
    await openTab(tab);
    assert.match(shown(), NOT_LOADED);
    assert.doesNotMatch(shown(), NOTHING, shown());
  }
});

test('受け取る側だけ読めていないときも、合計や差し引きを出さない', async () => {
  await start(world(), { transactions: ['t-pay'] });
  for (const tab of TABS) {
    await openTab(tab);
    assert.match(shown(), NOT_LOADED);
    assert.doesNotMatch(shown(), /¥/, shown());
  }
});

test('つながったら、開き直さなくても金額が出る', async () => {
  await start(world(), { transactions: [] });
  io.onDevice = null;
  deliver();
  await settled();
  assert.doesNotMatch(shown(), NOT_LOADED);
  assert.match(shown(), /¥300/);
  await openTab('unpaid');
  assert.match(shown(), /¥700/);
});

test('本当に支払いが無いときは、これまでどおり「¥0」「ありません」と出す', async () => {
  await start({ 'users/me': { name: '自分' } });
  assert.doesNotMatch(shown(), NOT_LOADED);
  assert.match(shown(), /¥0/);
  await openTab('unpaid');
  assert.match(shown(), /未払いはありません/);
});

test('使っている途中で通信が切れても、確かめてあった金額は消さない', async () => {
  const docs = world();
  delete docs['transactions/t-receive']; // 受け取る側は0件だと確かめてある
  await start(docs);
  await openTab('unpaid');
  assert.match(shown(), /¥700/);
  io.onDevice = { transactions: ['t-pay'] };
  deliver();
  await settled();
  assert.match(shown(), /¥700/);
  assert.doesNotMatch(shown(), NOT_LOADED);
});
