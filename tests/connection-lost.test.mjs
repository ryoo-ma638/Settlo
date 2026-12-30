import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { asModule, loadScreen, openApp, settled, textOf } from './helpers/screen.mjs';
import { io, resetIo, deliver } from './helpers/fake-client.mjs';

// 使っている途中で通信が切れると、0件の一覧は「端末にある空の結果」として届き直す。
// 一度つながって確かめた内容は、それで消したり「読み込めていません」に変えたりしない。
// つながらないまま開いたときは、これまでどおり「読み込めていません」と出す。
globalThis.window = new EventTarget(); // お知らせは、画面を閉じる合図を window で受け取る
const whole = { part: /[\s\S]+/ };
// ホームの金額のカードは、横に送る動きが画面の大きさを使うので、受け取った金額だけを出す物に替える
const carousel = asModule("export default { props: ['overview'], render() { return `支払う ¥${this.overview.pay.unpaid.amount}`; } };");
const { component: Home } = await loadScreen('views/HomeView.vue', {
  part: /<section data-tour="home-status">[\s\S]*?<\/section>\s*<section class="ongoing"[\s\S]*?<\/section>/,
  stubs: { 'PaymentCarousel.vue': carousel },
});
const { component: History } = await loadScreen('views/PaymentHistoryView.vue', whole);
const { component: Approvals } = await loadScreen('views/PendingApprovalsView.vue', whole);
const { component: Friends } = await loadScreen('views/FriendView.vue', { part: /<div class="friend__list">[\s\S]*?<\/template>\s*<\/div>(?=\s*<\/main>)/ });
const { component: Restore } = await loadScreen('views/TrashView.vue', { part: /<div class="trash__body">[\s\S]*<\/div>(?=\s*<BaseModal|\s*<Teleport|\s*<\/div>\s*$)/ });
const { component: Bell } = await loadScreen('components/NotificationIcon.vue', { part: /<div v-if="totalNotifs === 0" class="empty-msg">[^\n]*<\/div>/ });
const { component: Chats } = await loadScreen('views/ChatListView.vue', { part: /<main class="chats__body">[\s\S]*<\/main>/ });
const { component: PersonChats } = await loadScreen('views/PersonChatsView.vue', { part: /<main class="pchats__body">[\s\S]*<\/main>/ });
const routes = [
  { path: '/', component: Home },
  { path: '/payment-history', component: History },
  { path: '/approvals', component: Approvals },
  { path: '/friend', component: Friends },
  { path: '/trash', component: Restore },
  { path: '/bell', component: Bell },
  { path: '/chats', component: Chats },
  { path: '/chats/:uid', component: PersonChats },
];
const NOT_LOADED = /読み込めていません/;

// 払う側に1件だけある。ほかの一覧は0件
const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' },
  'transactions/t-pay': { paidById: 'me', paidToId: 'b', amount: 700, status: 'unpaid', itemName: '昼食' },
});
const NO_CACHE = {
  transactions: [], events: [], approvalHistory: [], notifications: [], friendRequests: [], trash: [], threads: [], 'users/me/friends': [], 'users/me/trash': [],
};
let app;
const start = async (path, onDevice = null) => {
  resetIo(world());
  io.onDevice = onDevice;
  app = await openApp(routes, path);
  await settled();
};
const cut = async () => { io.onDevice = { ...NO_CACHE, transactions: ['t-pay'] }; deliver(); await settled(); };
const connect = async () => { io.onDevice = null; deliver(); await settled(); };
const shown = () => textOf(app.root);
afterEach(() => { app?.close(); app = null; });

const SCREENS = [
  ['ホーム', '/', [/¥700/, /進行中のイベントはありません/]],
  ['支払い履歴', '/payment-history', [/相手B/, /¥700/]],
  ['承認', '/approvals', [/承認するものはありません/, /相手の承認待ちはありません/, /まだ履歴はありません/]],
  ['フレンドの一覧', '/friend', [/まだフレンドがいません/]],
  ['元に戻す', '/trash', [/取引はありません/]],
  ['お知らせ', '/bell', [/新しいお知らせはありません/]],
  ['相談の一覧', '/chats', [/まだ相談はありません/]],
  ['相手ごとの相談', '/chats/b', [/この相手との相談はまだありません/]],
];
for (const [name, path, contents] of SCREENS) {
  test(`${name}：途中で通信が切れても、確かめてあった内容をそのまま出す`, async () => {
    await start(path);
    for (const content of contents) assert.match(shown(), content);
    const before = shown();
    await cut();
    assert.doesNotMatch(shown(), NOT_LOADED);
    assert.equal(shown(), before);
  });

  test(`${name}：つながらないまま開いたら「読み込めていません」と出し、つながったら中身を出す`, async () => {
    await start(path, NO_CACHE);
    assert.match(shown(), NOT_LOADED);
    for (const content of contents) assert.doesNotMatch(shown(), content);
    await connect();
    assert.doesNotMatch(shown(), NOT_LOADED);
    for (const content of contents) assert.match(shown(), content);
  });
}

const TRASH_TABS = [['notice', /消したお知らせはありません/], ['pending', /保留中のものはありません/]];
test('元に戻す：ほかの2つのタブも、読み込めていないのに「ありません」と出さない', async () => {
  await start('/trash', NO_CACHE);
  for (const [tab, none] of TRASH_TABS) {
    app.state().tab = tab;
    await settled();
    assert.match(shown(), NOT_LOADED);
    assert.doesNotMatch(shown(), none);
  }
  await connect();
  for (const [tab, none] of TRASH_TABS) {
    app.state().tab = tab;
    await settled();
    assert.doesNotMatch(shown(), NOT_LOADED);
    assert.match(shown(), none);
  }
});

test('元に戻す：取引の記録だけ読み込めていないときも、「ありません」と言い切らない', async () => {
  await start('/trash', { trash: [] });
  assert.match(shown(), NOT_LOADED);
  assert.doesNotMatch(shown(), /取引はありません/);
});

test('お知らせ：フレンド申請だけ読み込めていないときも、「ありません」と言い切らない', async () => {
  await start('/bell', { friendRequests: [] });
  assert.match(shown(), NOT_LOADED);
});

test('お知らせ：届くまでは「ありません」ではなく「読み込み中」と出す', async () => {
  resetIo(world());
  app = await openApp(routes, '/bell');
  app.state().loadState = { friend: 'ready', notice: 'loading' };
  await settled();
  assert.match(shown(), /読み込み中/);
});

test('フレンドの一覧：取引だけ読み込めていないときは、「取引はまだありません」とみなさない', async () => {
  resetIo({ ...world(), 'users/me/friends/b': { uid: 'b', name: '相手B', isFriend: true } });
  io.onDevice = { transactions: [] };
  app = await openApp(routes, '/friend');
  await settled();
  const [friend] = app.state().processedList;
  assert.equal(friend.tradeCountState, 'error');
  assert.equal(friend.tradeCount, null);
  await connect();
  assert.equal(app.state().processedList[0].tradeCount, 1);
});
