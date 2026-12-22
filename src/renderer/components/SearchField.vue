<script setup lang="ts">
import { Search, X } from '@lucide/vue'

// The one search field of the app: a magnifier, the text, and a cross to empty it once
// something is typed. Escape empties it too. Its size and place are given by a class where
// it is used.

const text = defineModel<string>({ required: true })
defineProps<{ placeholder: string; label: string }>()

const input = ref<HTMLInputElement | null>(null)
const focus = (): void => input.value?.focus()
defineExpose({ focus })

function clear(): void {
  text.value = ''
  focus()
}

/** The first Escape empties the field; with nothing in it, the key is for whatever holds it. */
function onEscape(event: KeyboardEvent): void {
  if (!text.value) return
  event.preventDefault()
  event.stopPropagation()
  clear()
}
</script>

<template>
  <label class="search-field">
    <Search class="magnifier" :size="14" :stroke-width="2" />
    <input ref="input" v-model="text" type="text" :placeholder="placeholder" :aria-label="label" @keydown.esc="onEscape" />
    <button v-if="text" type="button" class="clear" aria-label="Clear the search" title="Clear" @click.prevent="clear"><X :size="13" :stroke-width="2.4" /></button>
  </label>
</template>

<style scoped>
.search-field {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 6px 0 14px;
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-pill);
  color: var(--text-faint);
}
.search-field:focus-within {
  border-color: var(--accent-strong);
}
.magnifier {
  flex-shrink: 0;
}
input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text);
  user-select: text;
}
.clear {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  background: none;
  border: none;
  border-radius: 50%;
  color: var(--text-muted);
}
.clear:hover {
  background: var(--bg-selected);
  color: var(--text);
}
</style>
