import assert from 'node:assert/strict';
import { test } from 'node:test';
import { todayInputValue, yenDigits } from '../src/lib/format.js';

test('日付の初期値は端末の今日になり、朝9時前でも前日にならない', () => {
  assert.equal(todayInputValue(new Date(2026, 11, 27, 0, 5)), '2026-12-27');
  assert.equal(todayInputValue(new Date(2026, 0, 3, 8, 59)), '2026-01-03');
});

test('金額の入力は、区切り・全角・マイナス・文字が混ざっても数字だけにする', () => {
  assert.equal(yenDigits('1,000'), '1000');
  assert.equal(yenDigits('１，２００円'), '1200');
  assert.equal(yenDigits('-500'), '500');
  assert.equal(yenDigits('123456789'), '12345678');
  assert.equal(yenDigits(null), '');
});

