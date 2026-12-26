import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, afterEach, mock } from 'node:test';
import { loadScreen, openApp, settled, press, textOf, walk } from './helpers/screen.mjs';
import { io, resetIo } from './helpers/fake-client.mjs';
import { toastMsg, hideToast } from '../src/lib/toast.js';

// チャットは共通のシェルの外で開くので、シェルにある知らせの表示が無い。
// 承認・拒否・送信が失敗したとき、チャットの画面そのものに理由が出ることを確かめる。
// チャットの処理と知らせの部品は本物。描くのは、会話の下にある「知らせ・承認・下書き・定型文」の部分。
const toast = await loadScreen('components/GlobalToast.vue', { part: /<div v-if="toastMsg"[\s\S]*?<\/div>/ });
const { component: Thread } = await loadScreen('views/ThreadView.vue', {
  part: /<div class="thread__toast">[\s\S]*?(?=<footer)/, stubs: { 'GlobalToast.vue': toast.url },
});
const blank = { render: () => null };
const routes = [{ path: '/', component: blank }, { path: '/thread/:id', component: Thread }, { path: '/payment', component: blank }];

const world = () => ({
  'users/me': { name: '自分' }, 'users/b': { name: '相手B' },
  'threads/talk-b': { participants: ['me', 'b'], participantNames: { me: '自分', b: '相手B' }, subjectLabel: '切符の件' },
  'transactions/t-ticket': { eventId: 'A', paidById: 'b', paidToId: 'me', amount: 200, status: 'awaiting_approval', approvalRequestId: 'r1', itemName: '切符' },
});
let app;
const start = async () => { resetIo(world()); app = await openApp(routes, '/thread/talk-b?other=b&tx=t-ticket'); };
const shown = () => textOf(app.root);
// わざと失敗させる間は、画面側が残すエラーの記録を出さない
const failing = (part, error = true) => {
  io.failOn = (path) => path.includes(part) && error;
  mock.method(console, 'error', () => {});
};
afterEach(() => { app?.close(); app = null; hideToast(); mock.restoreAll(); });

for (const [button, message] of [['承認する', '承認できませんでした'], ['拒否する', '拒否できませんでした']]) {
  test(`チャットで「${button}」が失敗したら、その画面に理由が出て、もう一度押せる`, async () => {
    await start();
    assert.doesNotMatch(shown(), /できませんでした/);
    failing('settlementBatch');
    await press(button, app.root);
    await settled();
    assert.ok(shown().includes(`${message}。電波状況を確認してもう一度お試しください。`), `画面に出ていない: ${shown()}`);

    io.failOn = null;
    await press(button, app.root);
    await settled();
    assert.equal(io.posts.filter(([name]) => name === 'decideSettlementApproval').length, 1);
    assert.doesNotMatch(shown(), /できませんでした/, 'やり直してうまくいったのに、失敗の知らせが残っている');
  });

  test(`「${button}」をサーバーが理由を付けて止めたら、その理由を出す`, async () => {
    await start();
    failing('settlementBatch', Object.assign(new Error('支払い状況が変わっています。'), { code: 'functions/failed-precondition' }));
    await press(button, app.root);
    await settled();
    assert.ok(shown().includes('支払い状況が変わっています。'), `画面に出ていない: ${shown()}`);
  });
}

test('チャットの送信が失敗したら知らせる。定型文でも、入力した文でも同じ', async () => {
  await start();
  failing('/messages/');
  await press('確認しました', app.root);
  await settled();
  assert.ok(shown().includes('送信できませんでした'), `画面に出ていない: ${shown()}`);
  assert.equal(app.state().draft, '', '定型文が、書きかけの入力欄へ入っている');

  // 権限が無いときの英語の文を、そのまま見せない
  failing('/messages/', Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
  app.state().draft = '明日払います';
  await app.state().send();
  await settled();
  assert.ok(shown().includes('送信できませんでした'));
  assert.doesNotMatch(shown(), /Missing/);
  assert.equal(app.state().draft, '明日払います', '送れなかった文が消えている');

  io.failOn = null;
  await app.state().send();
  await settled();
  assert.doesNotMatch(shown(), /できませんでした/, '送れたのに、失敗の知らせが残っている');
});

test('うまくいったときは、失敗の知らせを出さない', async () => {
  await start();
  await press('OKです', app.root);
  await press('承認する', app.root);
  await settled();
  assert.equal(toastMsg.value, '');
});

test('承認の途中で別の画面へ移り、その承認が失敗したら、何の件かを付けて知らせる', async () => {
  await start();
  let release;
  io.hold = new Promise((resolve) => { release = resolve; });
  const running = press('承認する', app.root);
  await app.go('/payment');
  io.hold = null;
  failing('settlementBatch');
  release();
  await running;
  assert.equal(toastMsg.value, '切符の件：承認できませんでした');
});

test('知らせは、会話と下の欄の間に置き、ボタンに重ねない', async () => {
  await start();
  toastMsg.value = '知らせ';
  await settled();
  const drawn = walk(app.root).filter((n) => String(n.props.class || '').split(' ').includes('gtoast'));
  assert.deepEqual(drawn.map((n) => n.props.class), ['gtoast gtoast--inline'], '画面の下の決まった位置に出てしまう');

  const thread = readFileSync(new URL('../src/views/ThreadView.vue', import.meta.url), 'utf8');
  assert.match(thread, /<\/main>\s*(<!--[\s\S]*?-->\s*)?<div class="thread__toast"><GlobalToast inline \/><\/div>\s*<div v-if="canApprove"/);
  assert.match(thread, /\.thread__toast \{[^}]*position: relative;[^}]*height: 0;/);
  const source = readFileSync(new URL('../src/components/GlobalToast.vue', import.meta.url), 'utf8');
  assert.match(source, /<Teleport to="body" :disabled="inline">/, '置いた場所ではなく、画面の外側へ出てしまう');
  assert.match(source, /\.gtoast--inline \{[^}]*position: absolute; bottom: 8px;[^}]*pointer-events: none;/);
});
