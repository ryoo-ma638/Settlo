const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { publishForRequest, paymentAddedPushBody, pushPolicy } = require('./paymentAddedNotificationsCore');

const KNOWN_CODES = ['invalid-argument', 'not-found', 'permission-denied', 'failed-precondition'];

const publishPaymentAddedNotifications = onCall({ region: 'asia-northeast1' }, async request => {
  if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'ログインが必要です。');
  try {
    return await publishForRequest({
      db: admin.firestore(),
      timestamp: () => admin.firestore.FieldValue.serverTimestamp(),
      authUid: request.auth.uid,
      data: request.data,
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    // 自分で決めた理由だけを返す。Firestoreの失敗は数字のコードで届き、そのまま渡すと別の例外になる
    if (error && KNOWN_CODES.includes(error.code)) throw new HttpsError(error.code, error.message);
    console.error('支払い追加のお知らせを作れませんでした:', error);
    throw new HttpsError('internal', 'お知らせを作成できませんでした。');
  }
});

module.exports = { publishPaymentAddedNotifications, paymentAddedPushBody, pushPolicy };
