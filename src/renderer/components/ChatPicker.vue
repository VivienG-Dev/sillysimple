<script setup lang="ts">
import { Check, ChevronDown, History } from '@lucide/vue'
import { onClickOutside } from '@vueuse/core'
import type { ChatSummary } from '@shared/types'

// The earlier chats with a character, in the chat's header: a button that opens the list.
// It replaced a system <select> (December 2026 redesign): the system's menu could not take
// the app's look, and said each chat on one cramped line.

const props = defineProps<{
  chats: ChatSummary[]
  activeId: string | null
  disabled?: boolean
}>()
const emit = defineEmits<{ pick: [id: string] }>()

const packsStore = usePacksStore()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const button = ref<HTMLButtonElement | null>(null)
onClickOutside(root, () => (open.value = false))

const active = computed(() => props.chats.find((chat) => chat.id === props.activeId) ?? null)

function countOf(chat: ChatSummary): string {
  const count = chat.messageCount <= 1 ? 'Not started yet' : `${chat.messageCount} messages`
  const pack = chat.packId && packsStore.find(chat.packId)
  return pack ? `${pack.name}, ${count.toLowerCase()}` : count
}

async function toggle(): Promise<void> {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  root.value?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
}

function pick(id: string): void {
  open.value = false
  button.value?.focus()
  if (id !== props.activeId) emit('pick', id)
}

/** Up and down move through the chats, Escape closes, like any menu. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation()
    open.value = false
    button.value?.focus()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const items = [...(root.value?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])]
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = event.key === 'ArrowDown' ? index + 1 : index - 1
  items[(next + items.length) % items.length]?.focus()
}

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) open.value = false
  },
)
</script>

<template>
  <div ref="root" class="picker">
    <button
      ref="button"
      type="button"
      class="current"
      :class="{ open }"
      aria-haspopup="menu"
      :aria-expanded="open"
      aria-label="Chats with this character"
      title="Your chats with this character"
      :disabled="disabled"
      @click="toggle"
    >
      <History :size="14" :stroke-width="2" />
      <span class="current-label">{{ active ? formatDateTime(active.updatedAt) : 'Chats' }}</span>
      <span class="count">{{ chats.length }}</span>
      <ChevronDown class="chevron" :size="14" :stroke-width="2" />
    </button>

    <div v-if="open" class="menu" role="menu" aria-label="Chats with this character" @keydown="onKeydown">
      <p class="menu-title">Your chats</p>
      <div class="menu-list">
        <button
          v-for="chat in chats"
          :key="chat.id"
          type="button"
          role="menuitemradio"
          class="item"
          :aria-checked="chat.id === activeId"
          @click="pick(chat.id)"
        >
          <span class="item-text">
            <span class="item-date">{{ formatDateTime(chat.updatedAt) }}</span>
            <span class="item-count">{{ countOf(chat) }}</span>
          </span>
          <Check v-if="chat.id === activeId" class="item-check" :size="15" :stroke-width="2.4" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
  -webkit-app-region: no-drag;
}

.current {
  height: 30px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px 0 12px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-soft);
  white-space: nowrap;
  transition:
    border-color 0.12s,
    background 0.12s;
}
.current svg {
  flex-shrink: 0;
  color: var(--text-muted);
}
.current:hover:not(:disabled),
.current.open {
  border-color: var(--border-hover);
  color: var(--text);
}
.count {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: grid;
  place-items: center;
  background: var(--bg-active);
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}
.chevron {
  transition: transform 0.15s;
}
.open .chevron {
  transform: rotate(180deg);
}

.menu {
  position: absolute;
  z-index: 20;
  top: calc(100% + 8px);
  right: 0;
  width: 260px;
  display: flex;
  flex-direction: column;
  padding: 6px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-xl);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  animation: menu-in 0.14s ease-out;
}
@keyframes menu-in {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .menu {
    animation: none;
  }
}
.menu-title {
  padding: 6px 10px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-faint);
}
.menu-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 320px;
  overflow-y: auto;
}
.item {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  background: transparent;
  border: none;
  border-radius: var(--radius-md);
  text-align: left;
}
.item:hover,
.item:focus-visible {
  background: var(--bg-button);
}
.item[aria-checked='true'] {
  background: var(--bg-active);
}
.item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.item-date {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.item-count {
  font-size: 11.5px;
  color: var(--text-faint);
}
.item-check {
  flex-shrink: 0;
  color: var(--accent-text);
}
</style>
