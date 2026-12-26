<template>
  <Teleport to="body" :disabled="inline">
    <transition name="toast">
      <div v-if="toastMsg" class="gtoast" :class="{ 'gtoast--inline': inline }" role="status" aria-live="polite">{{ toastMsg }}</div>
    </transition>
  </Teleport>
</template>

<script setup>
import { toastMsg } from '../lib/toast';

// inline … 画面の下の決まった位置ではなく、置いた場所のすぐ上に出す（チャット用）
defineProps({ inline: { type: Boolean, default: false } });
</script>

<style scoped>
.gtoast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--nav-h, 66px) + env(safe-area-inset-bottom, 0px) + 16px + var(--frame-inset-y));
  transform: translateX(-50%);
  max-width: min(92%, 440px);
  background: var(--c-ink, #0f172a);
  color: #fff;
  font-size: 13.5px;
  font-weight: var(--fw-bold, 700);
  line-height: 1.5;
  padding: 11px 18px;
  border-radius: var(--r-pill, 999px);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
  /* 完了の案内モーダル（z-index 99999）の上に出す。
     一番手応えが欲しい操作の直後に、暗幕に隠れて見えないことがあるため。 */
  z-index: 100000;
  text-align: center;
  white-space: pre-line;
}
/* 下の欄の高さが変わる画面で、ボタンに重ならないようにする。出ている間も下の画面を触れる */
.gtoast--inline { position: absolute; bottom: 8px; width: max-content; pointer-events: none; }
.toast-enter-active, .toast-leave-active { transition: opacity 0.25s ease, transform 0.25s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(-50%) translateY(8px); }
</style>
