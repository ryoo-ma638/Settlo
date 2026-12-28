import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { h } from 'vue';
import { loadModule, loadScreen, openApp, settled, textOf } from './helpers/screen.mjs';
import { io, resetIo, deliver } from './helpers/fake-client.mjs';

// つながらないまま開いたとき、読み込めていない金額や一覧を「¥0」「ありません」と言い切らない。
// アシスタント、イベントと支払いの詳細、会話、招待とフレンドの検索を、本物の画面で確かめる。
const { useGuideActions } = await loadModule('composables/useGuideActions.js');
const { component: ActionGuide } = await loadScreen('components/ActionGuide.vue', { part: /[\s\S]+/ });
const Assistant = { setup() { const { actions, state } = useGuideActions(); return () => h(ActionGuide, { actions: actions.value, state: state.value }); } };
const EventDetails = { ...(await loadScreen('views/EventDetails.vue', { part: /<div class="summary-card">[\s\S]*?(?=<div class="event-actions">)/ })).component };
const { component: Members } = await loadScreen('views/EventDetails.vue', { part: /<div v-if="modals\.participants"[\s\S]*?(?=<div v-if="modals\.editEvent")/ });
const { component: PaymentDetail } = await loadScreen('views/PaymentDetailView.vue', { part: /<div v-if="loading" class="state-msg">[\s\S]*?(?=<\/main>)/ });
const { fetchBatchTransactions } = await loadModule('lib/settlement.js');
const { component: Thread } = await loadScreen('views/ThreadView.vue', { part: /<main ref="scrollArea"[\s\S]*?<\/main>/ });
const { component: Invite } = await loadScreen('components/InviteModal.vue', { part: /<div class="user-list">[\s\S]*?<\/div>(?=\s*<div class="user-item")/ });
// 同じ画面の2か所を別々に描くので、1つ目は写しを取っておく
const FriendAdd = { ...(await loadScreen('components/FriendAddModal.vue', { part: /<div class="results">[\s\S]*?(?=<button class="modal-close")/ })).component };
const { component: FriendConfirm } = await loadScreen('components/FriendAddModal.vue', { part: /<div class="confirm-history"[\s\S]*?class="confirm-no-history">[^\n]*<\/p>/ });
const routes = [
  { path: '/guide', component: Assistant },
  { path: '/event/:id', component: EventDetails },
  { path: '/members/:id', component: Members },
  { path: '/payment-detail/:id', component: PaymentDetail },
  { path: '/thread/:id', component: Thread },
  { path: '/invite', component: Invite },
  { path: '/friend-add', component: FriendAdd, props: { isOpen: true } },
  { path: '/friend-confirm', component: FriendConfirm, props: { isOpen: true } },
];

// 3人のイベント。自分の分は300円、ほかの人の分が400円で、合わせて700円が残っている
const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' }, 'users/c': { name: '相手C' },
  'events/e1': { name: '旅行', participants: ['me', 'b', 'c'], invitationCode: 'ABC123' },
  'events/e1/history/h1': {
    payer: '相手B', payerUid: 'b', itemName: '昼食', amount: 1000, status: 'unpaid', transactionIds: ['t-me', 't-c'],
    shares: [{ uid: 'b', amount: 300 }, { uid: 'me', amount: 300 }, { uid: 'c', amount: 400 }],
  },
  'transactions/t-me': { eventId: 'e1', historyId: 'h1', paidById: 'me', paidToId: 'b', amount: 300, status: 'unpaid' },
  'transactions/t-c': { eventId: 'e1', historyId: 'h1', paidById: 'c', paidToId: 'b', amount: 400, status: 'unpaid' },
  'threads/pay-h1': { type: 'payment', participants: ['me', 'b', 'c'], transactionIds: ['t-me', 't-c'], subjectLabel: '昼食' },
  'threads/one': { participants: ['me', 'b'], participantNames: { b: '相手B' }, subjectLabel: '昼食' },
});
const NOTHING = {
  transactions: [], events: [], 'events/e1/history': [], threads: [], 'threads/one/messages': [], 'threads/pay-h1/messages': [], users: ['me'], 'users/me/friends': [], friendRequests: [],
};
let app;
const start = async (path, onDevice = null, docs = world()) => {
  resetIo(docs);
  io.onDevice = onDevice;
  app = await openApp(routes, path);
  await settled();
};
const change = async (onDevice) => { io.onDevice = onDevice; deliver(); await settled(); };
const shown = () => textOf(app.root);
afterEach(() => { app?.close(); app = null; });

test('アシスタント：読み込めていないのに「やることはありません」「すべて精算できています」と出さない', async () => {
  await start('/guide', NOTHING);
  assert.match(shown(), /読み込めていません/);
  assert.doesNotMatch(shown(), /やることはありません|精算できています/);
  await change(null);
  assert.match(shown(), /相手Bさんに ¥300 の未払いがあります/);
  assert.doesNotMatch(shown(), /読み込めていません/);
});

test('アシスタント：片方だけ読めたときは、読めた分を出し、ほかは分からないと添える', async () => {
  await start('/guide', { ...NOTHING, transactions: ['t-me'] });
  assert.match(shown(), /¥300 の未払いがあります/);
  assert.match(shown(), /ほかにやることがあるかを読み込めていません/);
});

test('アシスタント：本当に何も無いときと、そのあと通信が切れたときは、今までどおり出す', async () => {
  const docs = { 'users/me': { name: '自分' } };
  await start('/guide', null, docs);
  assert.match(shown(), /やることはありません/);
  const before = shown();
  await change(NOTHING);
  assert.equal(shown(), before);
});

test('アシスタント：共通の上のバーが、読み込みの状態を渡している', () => {
  const header = readFileSync(new URL('../src/components/AppHeader.vue', import.meta.url), 'utf8');
  assert.match(header, /<ActionGuide [^>]*:actions="guideActions" :state="guideState"/);
  assert.match(header, /state: guideState \} = useGuideActions\(\)/);
});

const EVENT_NONE = /¥|まとめて支払う金額はありません|該当する履歴はありません|0名/;
test('イベントの詳細：読み込めていないのに「¥0」「ありません」と出さず、つながったら金額を出す', async () => {
  await start('/event/e1', NOTHING);
  assert.match(shown(), /金額を読み込めていません/);
  assert.match(shown(), /精算額を読み込めていません/);
  assert.match(shown(), /履歴を読み込めていません/);
  assert.doesNotMatch(shown(), EVENT_NONE);
  await change(null);
  assert.match(shown(), /¥700/);
  assert.match(shown(), /立替の合計 ¥1,000/);
  assert.match(shown(), /3名/);
  assert.doesNotMatch(shown(), /読み込めていません/);
});

test('イベントの詳細：端末に自分の取引だけがあるとき、その分だけで計算した金額を出さない', async () => {
  await start('/event/e1', { ...NOTHING, events: ['e1'], transactions: ['t-me'] });
  assert.match(shown(), /金額を読み込めていません/);
  assert.doesNotMatch(shown(), /¥/);
  assert.equal(app.state().canStartNetSettlement, false);
});

test('イベントの詳細：途中で通信が切れても、確かめてあった内容をそのまま出す', async () => {
  await start('/event/e1');
  const before = shown();
  assert.match(before, /¥700/);
  await change({ ...NOTHING, events: ['e1'], 'events/e1/history': ['h1'], transactions: ['t-me', 't-c'] });
  assert.equal(shown(), before);
});

test('イベントの詳細：支払いを読めていないときは、「すべて完了しています」と案内して終わらせない', async () => {
  await start('/event/e1', { ...NOTHING, events: ['e1'] });
  app.state().handleEndEvent();
  assert.equal(app.state().alertState.title, 'まだ終了できません');
});

test('イベントの詳細：お知らせから開いた立て替えを、読めていないだけで「削除された」と案内しない', async () => {
  await start('/event/e1?history=h1', { ...NOTHING, events: ['e1'] });
  assert.equal(app.state().alertState.show, false);
  assert.equal(app.state().modals.historyDetail, false);
  await change(null);
  assert.equal(app.state().alertState.show, false);
  assert.equal(app.state().modals.historyDetail, true);
});

test('参加者の窓：フレンドか分からないうちは「フレンド申請」を出さず、支払いが見えないうちは退出させない', async () => {
  const docs = { ...world(), 'users/me/friends/b': { name: '相手B' } };
  await start('/members/e1', { ...NOTHING, events: ['e1'], users: ['me', 'b', 'c'] }, docs);
  await app.state().openParticipants();
  await settled();
  assert.match(shown(), /相手B/);
  assert.doesNotMatch(shown(), /フレンド申請|外れます/);
  assert.match(shown(), /支払いの状況を読み込めていません/);
  assert.equal(app.state().exitState.canLeave, false);
  await change(null);
  await app.state().openParticipants();
  await settled();
  assert.equal(shown().match(/フレンド申請/g).length, 1); // 相手Cだけ
  assert.match(shown(), /支払う分1件（¥300）/);
  assert.equal(app.state().exitState.canLeave, true);
});

test('支払いの詳細：イベントの「まとめて」を読めていないのに「精算が済んだか、取り消された」と出さない', async () => {
  await start('/payment-detail/unpaid-event-e1', NOTHING);
  assert.match(shown(), /支払いを読み込めませんでした/);
  assert.doesNotMatch(shown(), /取り消された/);
  app.close();
  await start('/payment-detail/unpaid-event-e1');
  assert.match(shown(), /¥300/);
  app.close();
  await start('/payment-detail/unpaid-event-e2');
  assert.match(shown(), /取り消された可能性/);
});

test('支払いの詳細：まとめて精算した支払いを読めていないときは、0件ではなく失敗として返す', async () => {
  const docs = { 'transactions/t1': { paidById: 'b', paidToId: 'me', amount: 300, settlementBatch: { id: 'batch', role: 'main' } } };
  resetIo(docs);
  io.onDevice = NOTHING;
  await assert.rejects(fetchBatchTransactions('me', 'batch', 'receive'));
  io.onDevice = null;
  assert.equal((await fetchBatchTransactions('me', 'batch', 'receive')).length, 1);
  assert.deepEqual(await fetchBatchTransactions('me', 'other', 'receive'), []);
});

test('会話：読み込めていないのに「まだメッセージはありません」と出さず、未読も消さない', async () => {
  await start('/thread/one', { ...NOTHING, threads: ['one'] });
  assert.match(shown(), /会話を読み込めていません/);
  assert.doesNotMatch(shown(), /まだメッセージはありません/);
  const cleared = () => io.writes.some((w) => w.path === 'threads/one' && 'unread.me' in w.data);
  assert.equal(cleared(), false);
  await change(null);
  assert.match(shown(), /まだメッセージはありません/);
  assert.equal(cleared(), true);
});

test('会話：会話の情報そのものが読めないときも、「読み込み中」のままにしない', async () => {
  await start('/thread/one?other=b', NOTHING);
  assert.match(shown(), /会話を読み込めていません/);
  assert.doesNotMatch(shown(), /読み込み中|まだメッセージはありません/);
  await change(null);
  assert.match(shown(), /まだメッセージはありません/);
});

test('会話：割り勘の会話を圏外で開いても、つながったあとに1対1の会話として保存し直さない', async () => {
  await start('/thread/pay-h1?other=b&otherName=相手B', NOTHING);
  assert.equal(io.posts.some(([name]) => name === 'ensureThread'), false);
  await change(null);
  assert.match(shown(), /2人中 0人が精算済み/);
  assert.equal(io.posts.some(([name]) => name === 'ensureThread'), false);
});

test('会話：圏外で開いてすぐ離れたら、つながっても読みに行かず、未読も残す', async () => {
  await start('/thread/one?other=b', NOTHING);
  await app.go('/guide');
  await change(null);
  assert.equal(io.posts.some(([name]) => name === 'ensureThread'), false);
  assert.equal(io.writes.length, 0);
});

test('会話：割り勘の人数は、読めた取引だけで「1人中」と数えない', async () => {
  await start('/thread/pay-h1', { ...NOTHING, threads: ['pay-h1'], transactions: ['t-me'] });
  assert.match(shown(), /精算の状況を読み込めていません/);
  assert.doesNotMatch(shown(), /人中/);
  await change(null);
  assert.match(shown(), /2人中 0人が精算済み/);
});

test('会話：取引の控えが無い古い会話で、取引が更新されても同じ人を2回数えない', async () => {
  const docs = world();
  delete docs['threads/pay-h1'].transactionIds;
  await start('/thread/pay-h1', null, docs);
  await change(null);
  assert.match(shown(), /2人中 0人が精算済み/);
});

test('招待：フレンドを読み込めていないのに「該当するユーザーがいません」と出さない', async () => {
  await start('/invite', NOTHING);
  app.state().startFriends();
  await settled();
  assert.match(shown(), /フレンドを読み込めていません/);
  await change(null);
  assert.match(shown(), /該当するユーザーがいません/);
  await change(NOTHING);
  app.state().searchQuery = '相手B';
  await settled();
  assert.match(shown(), /検索できませんでした/);
});

test('フレンドの検索：つながらないときに「見つかりませんでした」と出さない', async () => {
  await start('/friend-add', NOTHING);
  app.state().searchQuery = '相手';
  await settled();
  assert.match(shown(), /検索できませんでした/);
  assert.doesNotMatch(shown(), /見つかりませんでした/);
  await change(null);
  await app.state().performSearch();
  await settled();
  assert.match(shown(), /相手B/);
});

test('フレンド申請の確認：取引を読めていないのに「取引履歴はまだありません」と出さない', async () => {
  await start('/friend-confirm', NOTHING);
  await app.state().loadHistory('b');
  await settled();
  assert.match(shown(), /取引履歴を読み込めていません/);
  await change(null);
  await app.state().loadHistory('x');
  await settled();
  assert.match(shown(), /取引履歴はまだありません/);
});
