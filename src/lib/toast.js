import { ref } from 'vue';

// アプリ全体で使う軽量トースト（ネイティブ alert の置き換え・非ブロッキング）
export const toastMsg = ref('');
let timer = null;

export function showToast(msg, ms = 2200) {
  toastMsg.value = msg;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { toastMsg.value = ''; }, ms);
}

// もう一度押したときに、前の失敗の知らせを残さない（成功したのに「できませんでした」と見えるのを防ぐ）
export function hideToast() {
  if (timer) clearTimeout(timer);
  toastMsg.value = '';
}

// 保存の途中で別の画面へ移ったあとは、元の画面の案内は見えない。失敗したことだけを、何の件かを付けて短く知らせる。
export function showLateFailure(subject, title, message) {
  const what = title.endsWith('エラー') ? message.split('。')[0] : title;
  showToast(`${subject}：${what}`, 6000);
}
