<script setup lang="ts">
import { Check, ExternalLink, ImageOff, Lock, Palette } from '@lucide/vue'
import { NOVELAI, pictureCost } from '@shared/providers'
import type { KeysStatus, PictureModel, PictureSettings, PictureStatus } from '@shared/types'

// Settings › Pictures: have moments of the chat drawn. For now by NovelAI, with the user's
// own account. Every change is saved at once, as in Settings › Voice.

const settingsStore = useSettingsStore()
const picture = computed(() => settingsStore.settings.picture)

// The token lives in the main process, this page only knows whether one is saved.
const keys = ref<KeysStatus>({ slots: [], persistent: true })
const typedKey = ref('')
const hasSavedKey = computed(() => keys.value.slots.includes(NOVELAI.keySlot))

const status = ref<PictureStatus | null>(null)
const checking = ref(false)
async function check(): Promise<void> {
  const token = typedKey.value.trim()
  if (!token && !hasSavedKey.value) return
  checking.value = true
  status.value = await window.api.pictures.check(token || undefined)
  checking.value = false
  if (token && status.value.ok) {
    keys.value = await window.api.keys.set(NOVELAI.keySlot, token)
    typedKey.value = ''
  }
}
async function removeKey(): Promise<void> {
  keys.value = await window.api.keys.remove(NOVELAI.keySlot)
  status.value = null
}

async function choose(engine: PictureSettings['engine']): Promise<void> {
  await settingsStore.update({ picture: { engine } })
  if (engine === 'novelai' && !status.value) void check()
}

const models: { value: PictureModel; label: string }[] = [
  { value: 'curated', label: 'Curated' },
  { value: 'full', label: 'Full' },
]
const model = computed({
  get: () => picture.value.model,
  set: (value) => void settingsStore.update({ picture: { model: value } }),
})

const account = computed(() => (status.value?.ok ? status.value.account : null))
/** "about 40 pictures": what is left, in pictures of a character who has one on their card. */
const left = computed(() => (account.value ? Math.floor(account.value.anlas / pictureCost(account.value, true)) : 0))

onMounted(async () => {
  keys.value = await window.api.keys.status()
  if (picture.value.engine === 'novelai') await check()
})
</script>

<template>
  <div class="page">
    <header>
      <h1 class="title-serif">Pictures</h1>
      <p>
        Have a moment of the chat drawn, using the card's picture as a reference for the character and art style. Press Draw under a reply: you see what
        will be drawn and what it costs first. With an avatar, the keywords describe the current outfit and scene;
        without one, they also describe the character's appearance.
      </p>
    </header>

    <section class="card">
      <div class="options" role="radiogroup" aria-label="What draws the pictures">
        <label class="option" :class="{ selected: picture.engine === 'off' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'off'" @change="choose('off')" />
          <span class="radio" />
          <span class="icon"><ImageOff :size="18" :stroke-width="1.8" /></span>
          <span class="option-text">
            <span class="option-title">No pictures</span>
            <span class="option-description">Nothing is drawn, and nothing is sent anywhere.</span>
          </span>
        </label>
        <label class="option" :class="{ selected: picture.engine === 'novelai' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'novelai'" @change="choose('novelai')" />
          <span class="radio" />
          <span class="icon"><Palette :size="18" :stroke-width="1.8" /></span>
          <span class="option-text">
            <span class="option-title">NovelAI</span>
            <span class="option-description">Anime pictures, in a few seconds. Online, with your own NovelAI account; paid in Anlas, NovelAI's credits.</span>
          </span>
          <span v-if="picture.engine === 'novelai' && account" class="pill ok"><Check :size="13" :stroke-width="2.4" />Connected</span>
        </label>
      </div>

      <template v-if="picture.engine === 'novelai'">
        <div class="details">
          <p class="hint">
            On NovelAI's stories page, open the settings (the gear), then <strong>Account</strong>, then
            <strong>Get Persistent API Token</strong>. A new token replaces the one before.
            <a :href="NOVELAI.keyUrl" target="_blank" rel="noreferrer">Open NovelAI<ExternalLink :size="12" :stroke-width="2" /></a>
          </p>
          <ApiKeyField
            v-model="typedKey"
            :saved="hasSavedKey"
            :persistent="keys.persistent"
            :checking="checking"
            :placeholder="NOVELAI.keyPlaceholder"
            @check="check"
            @remove="removeKey"
          />
        </div>
        <p v-if="!keys.persistent" class="notice">
          This computer has no secure place to keep keys, so yours is only kept until you quit the app.
        </p>
        <div aria-live="polite">
          <p v-if="checking" class="notice">Asking NovelAI…</p>
          <p v-else-if="status && !status.ok" class="notice error">
            {{ status.error }} <button type="button" class="link" @click="check">Try again</button>
          </p>
          <p v-else-if="account" class="notice">
            {{ account.anlas.toLocaleString('en') }} Anlas left: about {{ left.toLocaleString('en') }} pictures.
            {{
              account.opus
                ? 'With Opus, a picture costs about 5 Anlas, for the use of the card\'s picture.'
                : 'Without the Opus plan, a picture costs about 25 Anlas.'
            }}
          </p>
        </div>
        <p class="privacy leaves">
          <Lock :size="13" :stroke-width="2" />
          The keywords you see and the character's picture are sent to NovelAI when you press Draw. The chat is not.
        </p>
      </template>
    </section>

    <section v-if="picture.engine === 'novelai'" class="card">
      <div class="setting">
        <div class="setting-text">
          <span class="setting-title">NovelAI model</span>
          <span class="hint">
            Curated learned from sorted pictures: cleaner, steadier. Full learned from many more: it knows more styles
            and things, and is less predictable. Same price.
          </span>
        </div>
        <SegmentedControl v-model="model" :options="models" label="NovelAI model" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
h1 {
  font-size: 26px;
}
header p {
  color: var(--text-dim);
  line-height: 1.5;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-lg);
}

.options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.option {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  background: var(--bg-sunken);
  border: 1.5px solid var(--border-field);
  border-radius: var(--radius-lg);
  cursor: pointer;
}
.option:hover:not(.selected) {
  border-color: var(--border-hover);
}
.option.selected {
  background: var(--accent-bg);
  border-color: var(--accent-hover);
}
.option:has(:focus-visible) {
  outline: 2px solid var(--accent-strong);
  outline-offset: 2px;
}
.radio {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border: 1.5px solid #685042;
  border-radius: 50%;
}
.selected > .radio {
  border: 5px solid var(--accent-strong);
}
.icon {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-tile);
  border-radius: var(--radius-md);
  color: var(--accent-soft);
}
.option-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.option-title {
  font-size: 14px;
  font-weight: 700;
}
.option-description {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-dim);
}
.pill {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.pill.ok {
  background: var(--success-bg);
  color: var(--success-text);
}

.details {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.link {
  padding: 0;
  background: none;
  border: none;
  color: var(--accent-text);
  font-weight: 600;
}
.link:hover {
  text-decoration: underline;
}

.hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-faint);
}
.hint strong {
  font-weight: 600;
  color: var(--text-muted);
}
.hint a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 4px;
  font-weight: 600;
}
.notice {
  padding: 12px 14px;
  background: var(--bg-sunken);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-lg);
  color: var(--text-muted);
  line-height: 1.5;
}
.notice.error {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-text);
}
.privacy {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-dim);
}
.privacy.leaves {
  color: var(--warning-text);
}

.setting {
  display: flex;
  align-items: center;
  gap: 20px;
}
.setting-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.setting-title {
  font-weight: 600;
}
</style>
