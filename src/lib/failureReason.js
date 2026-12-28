// 失敗したときに、理由に合わせて「次にすること」を返す。
// Firestoreへの保存は、つながらない間は失敗にならずに待ち続ける。失敗として届くのは
// 「書く権限がない」「対象が消えている」が多いので、何でも電波のせいにしない。
const RELOAD = '画面を開き直して、今の状態を確かめてください。';

export function failureReason(error) {
  const code = String(error?.code || '').split('/').pop();
  if (code === 'permission-denied' || code === 'unauthorized') return `内容が変わったか、操作できる人が限られています。${RELOAD}`;
  if (code === 'not-found' || code === 'object-not-found') return `対象が見つかりません。ほかの人が消した可能性があります。${RELOAD}`;
  if (code === 'unauthenticated') return 'ログインし直してから、もう一度お試しください。';
  if (code === 'resource-exhausted' || code === 'quota-exceeded') return '利用が混み合っています。時間をおいて、もう一度お試しください。';
  return '通信できているか確かめて、もう一度お試しください。';
}

// 一覧の読み込みは、つながらなくてもエラーにならず、空の結果が返る。
// それを「ありません」「¥0」と出すと事実と違うので、確かな空かどうかを見分ける。
export function isUnknownEmpty(snapshot) {
  return !!snapshot && snapshot.empty === true && snapshot.metadata?.fromCache === true;
}

// 購読したままの一覧で使う。購読1つにつき1つ作り、届いた結果を順に渡す。
// 途中で通信が切れると、0件の一覧も「端末にある空の結果」として届き直す。
// 一度サーバーに確かめたあとなら、最後に確かめた内容を出したままにする。
// 画面で絞り込んでから出す一覧は、絞り込んだあとに0件かどうかを2つ目に渡す。
export function unknownEmptyWatcher() {
  let confirmed = false;
  return (snapshot, empty = snapshot?.empty === true) => {
    if (snapshot?.metadata?.fromCache === false) confirmed = true;
    return !confirmed && empty && snapshot?.metadata?.fromCache === true;
  };
}

// いくつかに分けて読む画面の状態を1つにまとめる。1つでも読み込めていなければ 'failed'。
export function combinedLoadState(states) {
  if (states.includes('failed')) return 'failed';
  return states.includes('loading') ? 'loading' : 'ready';
}

// サーバーが日本語で理由を返したときだけ、その文を使う。
// 通信の失敗は「internal」「deadline-exceeded」のような英字で届くので、そのままは出さない。
export function serverReason(error, fallback = failureReason(error)) {
  const message = String(error?.message || '');
  return /[ぁ-んァ-ヶ一-龠]/.test(message) ? message : fallback;
}
