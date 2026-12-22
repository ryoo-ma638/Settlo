import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/views/TrashView.vue', import.meta.url), 'utf8');
const eventList = readFileSync(new URL('../src/views/EventViews.vue', import.meta.url), 'utf8');

test('この画面は取引だけを扱い、非表示にしたイベントはイベント一覧から戻す', () => {
  assert.match(source, /trashedItems\.value\.filter\(i => i\.type !== 'event'\)/);
  assert.match(eventList, /非表示にしたイベント（/);
  assert.match(source, /復元できる取引はありません/);
  assert.match(source, /保留中のものはありません/);
});

test('読込失敗と権限不明を期限切れと断定しない', () => {
  assert.match(source, /通信状況を確認してください/);
  assert.match(source, /権限またはログイン状態を確認してください/);
  assert.doesNotMatch(source, /permission-denied[^\n]*期限切れ/);
});

test('保留にも元の削除日基準の残日数を表示する', () => {
  assert.match(source, /元の削除日から7日で自動的に整理されます/);
  assert.match(source, /あと\{\{ daysLeft\(item\) \}\}日/);
});

test('共有する金銭記録には手動削除を出さない', () => {
  assert.match(source, /共有するお金の記録は、この画面から消せません/);
  assert.match(source, /v-if="item.type === 'event'" class="btn-outline act"/);
  assert.match(source, /if \(item.type !== 'event'\) return/);
});

test('相手と共有する記録は、この画面から戻せず、理由と戻し方を伝える', () => {
  // ボタンを出さないだけでなく、呼ばれても何もしない
  for (const name of ['askRestorePayment', 'restorePayment', 'askRestoreSettlement', 'requestSettlementRestore']) {
    assert.match(source, new RegExp(`const ${name} = [^\\n]*\\n  if \\(item\\._loc === 'shared'\\) return;`), name);
  }
  for (const action of ['askRestorePayment', 'askRestoreSettlement', 'askCancelPending']) {
    const button = source.split('\n').findIndex((line) => line.includes(`@click="${action}(item)"`));
    const nearby = source.split('\n').slice(button - 1, button + 1).join('\n');
    assert.match(nearby, /item\._loc !== 'shared'/, action);
  }
  assert.match(source, /相手と共有している記録です。ここからは戻せません。相手のお知らせで「正しくない」を選んでもらうと元に戻せます/);
  assert.match(source, /相手と共有している記録のため、この画面からは取り消せません/);
});

test('画面名と復元操作を対象別の言葉で区別する', () => {
  assert.match(source, /PageHeader title="元に戻す"/);
  assert.match(source, />表示を戻す<\/button>/);
  assert.match(source, />取引を復元<\/button>/);
  assert.match(source, />未精算へ戻す<\/button>/);
});

test('イベント表示と旧形式の未精算戻しは影響範囲を説明する', () => {
  assert.match(source, /ほかの参加者の一覧は変わりません/);
  assert.match(source, /参加者への通知や確認依頼は送りません/);
  assert.doesNotMatch(source, /type: 'event_restored'/);
  assert.match(source, /承認されるまでは精算済みのままです/);
  assert.match(source, /実際の送金は取り消されません/);
});
