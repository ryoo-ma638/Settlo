// PayPayの受け取りリンクかどうかを、行き先のサーバー名で確かめる。
// 受け取りリンクに使われているサーバー名だけを、ここに並べる。
const PAYPAY_HOSTS = ['qr.paypay.ne.jp', 'paypay.me'];

export function isPayPayLink(value) {
  if (typeof value !== 'string') return false;
  let url;
  try { url = new URL(value.trim()); } catch { return false; }
  return url.protocol === 'https:' && PAYPAY_HOSTS.includes(url.hostname)
    && !url.port && !url.username && !url.password;
}
