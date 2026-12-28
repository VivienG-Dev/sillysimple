<script setup lang="ts">
import { Download, LoaderCircle, RefreshCw, Trash2, X } from '@lucide/vue'
import { pictureDestination, pictureRates, pictureTextMax } from '@shared/providers'
import type { ChatPicture } from '@shared/types'

// Under a message: the pictures drawn of it, and the panel that prepares one (what will be
// drawn, what it costs). See stores/pictures.ts.

const props = defineProps<{ messageId: string; name: string; pictures: ChatPicture[] }>()

const picturesStore = usePicturesStore()
const settingsStore = useSettingsStore()
const settings = computed(() => settingsStore.settings.picture)
const { confirm } = useConfirm()
const toast = useToast()

const draft = computed(() => (picturesStore.draft?.messageId === props.messageId ? picturesStore.draft : null))
const address = (picture: ChatPicture): string => `card://picture/${picture.id}`

const price = computed(() => {
  if (picturesStore.pricing) return settings.value.engine === 'comfyui' ? 'Looking for ComfyUI…' : 'Checking the price…'
  const quote = draft.value?.quote
  if (!quote) return settings.value.engine === 'comfyui' ? 'ComfyUI is not ready' : 'Price not checked'
  if (quote.currency === 'none') return 'Free: drawn by your own computer'
  if (quote.currency === 'anlas') return `${quote.amount === 0 ? 'Included in your Opus plan' : `Costs about ${quote.amount} Anlas`} · ${quote.balance?.toLocaleString('en')} left`
  return `${quote.amount === null ? 'Variable price' : `Estimated $${quote.amount.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`} per image${quote.balance === null ? '' : ` · $${quote.balance.toFixed(2)} available`}`
})

// The panel, then the picture, open at the foot of the chat: bring them in sight.
const root = ref<HTMLElement | null>(null)
watch(
  () => [draft.value?.phase, props.pictures.length],
  async () => {
    if (!draft.value && props.pictures.length === 0) return
    await nextTick()
    root.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  },
)

const shown = ref<ChatPicture | null>(null)
const viewer = ref<HTMLDialogElement | null>(null)
async function enlarge(picture: ChatPicture): Promise<void> {
  shown.value = picture
  await nextTick()
  viewer.value?.showModal()
}

async function save(picture: ChatPicture): Promise<void> {
  if (await window.api.pictures.save(picture.id)) toast.show('Picture saved')
}

async function remove(picture: ChatPicture): Promise<void> {
  const confirmed = await confirm({ title: 'Delete this picture?', message: 'It will be gone for good. The message stays.', confirmLabel: 'Delete picture' })
  if (!confirmed) return
  viewer.value?.close()
  await picturesStore.remove(props.messageId, picture.id)
}
</script>

<template>
  <div v-if="draft || pictures.length > 0" ref="root" class="pictures">
    <div v-if="pictures.length > 0" class="row">
      <figure v-for="picture in pictures" :key="picture.id">
        <button type="button" class="open" :aria-label="`Enlarge the picture of ${name}`" @click="enlarge(picture)">
          <img :src="address(picture)" :alt="picture.text" />
        </button>
        <figcaption>
          <span v-if="picture.model" class="source" :title="picture.model">{{ picture.costUsd !== undefined ? `$${picture.costUsd.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}` : picture.engine }}</span>
          <button type="button" aria-label="Save the picture" title="Save the picture" @click="save(picture)"><Download :size="14" /></button>
          <button type="button" aria-label="Delete the picture" title="Delete the picture" @click="remove(picture)"><Trash2 :size="14" /></button>
        </figcaption>
      </figure>
    </div>

    <form v-if="draft" class="panel" @submit.prevent="picturesStore.draw()" @keydown.esc.stop="picturesStore.close()">
      <div class="title">
        <span>Draw this moment</span>
        <button v-if="draft.phase !== 'drawing'" type="button" class="icon" aria-label="Close" title="Close" @click="picturesStore.close()"><X :size="14" /></button>
      </div>

      <p v-if="draft.phase === 'describing'" class="wait" role="status"><LoaderCircle :size="15" class="spin" />Looking at the scene…</p>
      <template v-else>
        <textarea
          v-model="draft.text"
          class="field"
          :rows="settings.engine !== 'comfyui' ? 4 : picturesStore.prose ? 9 : 8"
          :maxlength="pictureTextMax(settings.engine)"
          spellcheck="false"
          aria-label="What to draw"
          :placeholder="picturesStore.prose ? 'The character wears a blue coat and sits by the window, smiling as snow falls outside.' : settings.engine === 'comfyui' ? '1girl, red hair, green eyes\nShe leans over the table and pours tea into a cup, holding the pot with both hands.\npouring, leaning forward, cowboy shot, kitchen, morning, blue coat' : draft.withCard ? 'blue coat, upper body, smile, snow, forest' : '1girl, red hair, green eyes, blue coat, upper body, smile, snow, forest'"
          :disabled="draft.phase === 'drawing'"
        />
        <p class="hint">
          Prepared by your chat model from this reply and recent messages. Review and change what you like before sending it to {{ picturesStore.service }}.
          {{ draft.withCard ? `${name}'s avatar supplies their appearance. Describe the current outfit, pose and scene here.` : `${name} has no picture: describe them well.` }}
        </p>
      </template>

      <p v-if="draft.error" class="error" role="alert">
        {{ draft.error }} <RouterLink v-if="draft.error.includes('Settings')" to="/settings/pictures">Open</RouterLink>
      </p>
      <p v-if="picturesStore.stale" class="error" role="alert">The image settings changed. Use Describe again before drawing.</p>
      <p v-if="draft.quote && draft.quote.currency !== 'anlas'" class="hint">
        {{ draft.quote.detail }}<template v-if="draft.quote.currency === 'none'">.</template>
        <a v-if="draft.quote.currency === 'usd'" :href="pictureRates(settings.engine)" target="_blank" rel="noreferrer">Model rates</a>
        The description and avatar are sent to {{ pictureDestination(settings) }} when you press Draw.
      </p>

      <div v-if="draft.phase !== 'describing'" class="foot">
        <span class="price" :class="{ short: picturesStore.tooDear }">{{ picturesStore.tooDear ? `Not enough credits. ${price}` : price }}</span>
        <button v-if="!draft.quote && !picturesStore.stale" type="button" class="btn btn-small" :disabled="picturesStore.pricing" @click="picturesStore.refreshPrice()">{{ settings.engine === 'comfyui' ? 'Try again' : 'Check price' }}</button>
        <button type="button" class="btn btn-small" title="Have the model describe the scene again" :disabled="draft.phase === 'drawing'" @click="picturesStore.describeAgain()">
          <RefreshCw :size="13" />Describe again
        </button>
        <button type="submit" class="btn btn-small btn-primary" :disabled="draft.phase === 'drawing' || !draft.text.trim() || !draft.quote || picturesStore.pricing || picturesStore.stale || picturesStore.tooDear">
          <LoaderCircle v-if="draft.phase === 'drawing'" :size="13" class="spin" />{{ draft.phase === 'drawing' ? 'Drawing…' : 'Draw' }}
        </button>
      </div>
    </form>

    <dialog ref="viewer" class="viewer" @click="viewer?.close()" @close="shown = null">
      <img v-if="shown" :src="address(shown)" :alt="shown.text" />
    </dialog>
  </div>
</template>

<style scoped>
.pictures {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 6px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
figure {
  position: relative;
  margin: 0;
}
.open {
  display: block;
  padding: 0;
  background: var(--bg-sunken);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  overflow: hidden;
  cursor: zoom-in;
}
.open img {
  display: block;
  width: 260px;
  aspect-ratio: 832 / 1216; /* Its room is there before it is loaded. */
  object-fit: cover;
}
.row figure:only-child img {
  width: 300px;
}
figcaption {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.12s;
}
.source {
  align-self: center;
  padding: 5px 8px;
  border-radius: var(--radius-pill);
  background: rgb(11 7 4 / 0.72);
  color: #fff;
  font-size: 11px;
}
figure:hover figcaption,
figcaption:focus-within {
  opacity: 1;
}
figcaption button {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  padding: 0;
  background: rgb(11 7 4 / 0.72);
  border: none;
  border-radius: 50%;
  color: #fff;
}
figcaption button:hover {
  background: rgb(11 7 4 / 0.92);
}

.panel {
  width: 560px;
  max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 14px 14px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
}
.title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
  font-size: 13px;
  font-weight: 600;
}
.icon {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: var(--text-muted);
}
.icon:hover {
  background: var(--bg-button);
  color: var(--text);
}
.wait {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  color: var(--text-muted);
}
textarea {
  resize: vertical;
  line-height: 1.5;
}
.hint {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--text-faint);
}
.error {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--danger-text);
}
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.price {
  flex: 1;
  font-size: 12px;
  color: var(--text-muted);
}
.price.short {
  color: var(--warning-text);
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spin {
    animation-duration: 3s;
  }
}

.viewer {
  max-width: none;
  max-height: none;
  padding: 0;
  background: transparent;
  border: none;
  cursor: zoom-out;
}
.viewer::backdrop {
  background: rgb(11 7 4 / 0.82);
}
.viewer img {
  display: block;
  max-width: calc(100vw - 64px);
  max-height: calc(100vh - 64px);
  border-radius: var(--radius-lg);
}
</style>
