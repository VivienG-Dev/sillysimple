<script setup lang="ts">
import { Check } from '@lucide/vue'

// The message of useToast(), at the bottom of the window.
const { current } = useToast()
</script>

<template>
  <div class="toast-area" role="status" aria-live="polite">
    <Transition name="toast">
      <p v-if="current" :key="current.id" class="toast">
        <span class="tick"><Check :size="13" :stroke-width="3" /></span>{{ current.text }}
      </p>
    </Transition>
  </div>
</template>

<style scoped>
.toast-area {
  position: fixed;
  z-index: 100;
  left: 0;
  right: 0;
  /* At the top, under the title bar: at the bottom it would cover the message box. */
  top: calc(var(--window-bar-height) + 16px);
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.toast {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 9px 18px 9px 10px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}
.tick {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  background: var(--success);
  border-radius: 50%;
  color: #fff;
  animation: tick-pop 0.4s cubic-bezier(0.3, 1.8, 0.5, 1) 0.1s both;
}
@keyframes tick-pop {
  from {
    transform: scale(0.3);
  }
}
.toast-enter-active {
  transition:
    opacity 0.22s ease-out,
    transform 0.3s cubic-bezier(0.2, 1.3, 0.4, 1);
}
.toast-leave-active {
  transition:
    opacity 0.2s ease-in,
    transform 0.2s ease-in;
}
.toast-enter-from {
  opacity: 0;
  transform: translateY(-16px) scale(0.96);
}
.toast-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
@media (prefers-reduced-motion: reduce) {
  .tick {
    animation: none;
  }
  .toast-enter-active,
  .toast-leave-active {
    transition: opacity 0.15s;
  }
  .toast-enter-from,
  .toast-leave-to {
    transform: none;
  }
}
</style>
