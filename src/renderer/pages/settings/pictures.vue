<script setup lang="ts">
import { Check, ExternalLink, ImageOff, Lock, Palette, Camera } from '@lucide/vue'
import { pictureService, pictureCost } from '@shared/providers'
import type { KeysStatus, PictureModel, PictureSettings, PictureStatus, PictureStyle, PictureQuote } from '@shared/types'

const settingsStore = useSettingsStore()
const picture = computed(() => settingsStore.settings.picture)
const service = computed(() => pictureService(picture.value.engine))
const keys = ref<KeysStatus>({ slots: [], persistent: true })
const typedKey = ref('')
const hasSavedKey = computed(() => keys.value.slots.includes(service.value.keySlot))
const status = ref<PictureStatus | null>(null)
const checking = ref(false)
const quote = ref<PictureQuote | null>(null)
const quoteError = ref('')
let checkVersion = 0
let priceVersion = 0
const connected = computed(() => status.value?.ok && status.value.engine === picture.value.engine)
const account = computed(() => status.value?.ok && status.value.engine === 'novelai' ? status.value.account : null)
const imageModels = computed(() => status.value?.ok && status.value.engine === 'openrouter' ? status.value.models : [])
const left = computed(() => account.value ? Math.floor(account.value.anlas / pictureCost(account.value, true)) : 0)

async function check(): Promise<void> {
  const token = typedKey.value.trim()
  if (!token && !hasSavedKey.value) return
  const version = ++checkVersion
  const engine = picture.value.engine
  const slot = service.value.keySlot
  checking.value = true
  try {
    const result = await window.api.pictures.check(token || undefined)
    if (version !== checkVersion || engine !== picture.value.engine) return
    status.value = result
    if (token && result.ok && result.engine === engine) {
      keys.value = await window.api.keys.set(slot, token)
      typedKey.value = ''
    }
    if (result.ok && result.engine === 'openrouter') await loadPrice()
  } catch {
    if (version === checkVersion) status.value = { ok: false, error: 'Could not check the connection. Try again.' }
  } finally {
    if (version === checkVersion) checking.value = false
  }
}

async function loadPrice(): Promise<void> {
  const version = ++priceVersion
  quote.value = null
  quoteError.value = ''
  try {
    const result = await window.api.pictures.quote(true)
    if (version !== priceVersion) return
    if (result.ok) quote.value = result.quote
    else quoteError.value = result.error
  } catch {
    if (version === priceVersion) quoteError.value = 'The price could not be checked. Try again.'
  }
}

async function removeKey(): Promise<void> {
  ++checkVersion
  ++priceVersion
  keys.value = await window.api.keys.remove(service.value.keySlot)
  status.value = null
  quote.value = null
  quoteError.value = ''
  checking.value = false
}

async function choose(engine: PictureSettings['engine']): Promise<void> {
  ++checkVersion
  ++priceVersion
  checking.value = false
  typedKey.value = ''
  status.value = null
  quote.value = null
  quoteError.value = ''
  await settingsStore.update({ picture: { engine } })
  if (engine !== 'off') await check()
}

const models: { value: PictureModel; label: string }[] = [{ value: 'curated', label: 'Curated' }, { value: 'full', label: 'Full' }]
const model = computed({ get: () => picture.value.model, set: (value) => void settingsStore.update({ picture: { model: value } }) })
const styles: { value: PictureStyle; label: string }[] = [{ value: 'avatar', label: 'Like the avatar' }, { value: 'realistic', label: 'Realistic' }, { value: 'anime', label: 'Anime' }]
const style = computed({ get: () => picture.value.openrouterStyle, set: (value) => void settingsStore.update({ picture: { openrouterStyle: value } }) })
async function chooseModel(event: Event): Promise<void> {
  await settingsStore.update({ picture: { openrouterModel: (event.target as HTMLSelectElement).value } })
  await loadPrice()
}
const modelUrl = computed(() => `https://openrouter.ai/${picture.value.openrouterModel.split('/').map(encodeURIComponent).join('/')}`)

onMounted(async () => {
  keys.value = await window.api.keys.status()
  if (picture.value.engine !== 'off') await check()
})
onUnmounted(() => { ++checkVersion; ++priceVersion })
</script>

<template>
  <div class="page">
    <header>
      <h1 class="title-serif">Pictures</h1>
      <p>Have a moment of the chat drawn, using the avatar as a reference for the character. Press Draw under a reply to review the scene and price before generating.</p>
    </header>

    <section class="card">
      <div class="options" role="radiogroup" aria-label="What draws the pictures">
        <label class="option" :class="{ selected: picture.engine === 'off' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'off'" @change="choose('off')" />
          <span class="radio" /><span class="icon"><ImageOff :size="18" /></span>
          <span class="option-text"><span class="option-title">No pictures</span><span class="option-description">Nothing is drawn, and nothing is sent anywhere.</span></span>
        </label>
        <label class="option" :class="{ selected: picture.engine === 'novelai' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'novelai'" @change="choose('novelai')" />
          <span class="radio" /><span class="icon"><Palette :size="18" /></span>
          <span class="option-text"><span class="option-title">NovelAI</span><span class="option-description">Anime illustrations with your NovelAI account. Paid in Anlas.</span></span>
          <span v-if="picture.engine === 'novelai' && connected" class="pill ok"><Check :size="13" />Connected</span>
        </label>
        <label class="option" :class="{ selected: picture.engine === 'openrouter' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'openrouter'" @change="choose('openrouter')" />
          <span class="radio" /><span class="icon"><Camera :size="18" /></span>
          <span class="option-text"><span class="option-title">OpenRouter</span><span class="option-description">Realistic pictures and illustrations. Choose a model that accepts your avatar; pay per image or usage.</span></span>
          <span v-if="picture.engine === 'openrouter' && connected" class="pill ok"><Check :size="13" />Connected</span>
        </label>
      </div>

      <template v-if="picture.engine !== 'off'">
        <div class="details">
          <p v-if="picture.engine === 'novelai'" class="hint">On NovelAI's stories page, open the settings, then <strong>Account → Get Persistent API Token</strong>. A new token replaces the one before.</p>
          <p v-else class="hint">Create an OpenRouter API key and add credits to your account. You can paste the same key you use for chat; this copy is saved separately for pictures.</p>
          <p class="hint"><a :href="service.keyUrl" target="_blank" rel="noreferrer">Open {{ service.name }}<ExternalLink :size="12" /></a></p>
          <ApiKeyField v-model="typedKey" :saved="hasSavedKey" :persistent="keys.persistent" :checking="checking" :placeholder="service.keyPlaceholder" @check="check" @remove="removeKey" />
        </div>
        <p v-if="!keys.persistent" class="notice">This computer has no secure place to keep keys, so yours is only kept until you quit the app.</p>
        <div aria-live="polite">
          <p v-if="checking" class="notice">Asking {{ service.name }}…</p>
          <p v-else-if="status && !status.ok" class="notice error">{{ status.error }} <button type="button" class="link" @click="check">Try again</button></p>
          <p v-else-if="account" class="notice">
            {{ account.anlas.toLocaleString('en') }} Anlas left: about {{ left.toLocaleString('en') }} pictures with an avatar.
            {{ account.opus ? 'With Opus, about 5 Anlas per picture for the reference.' : 'Without Opus, about 25 Anlas per picture.' }}
          </p>
          <p v-else-if="status?.ok && status.engine === 'openrouter'" class="notice">
            {{ status.balanceUsd === null ? 'Connected. The remaining budget is not available for this key.' : `$${status.balanceUsd.toFixed(2)} available within your account and key budget.` }}
          </p>
        </div>
        <p class="privacy leaves"><Lock :size="13" />The description and avatar are sent to {{ service.name }}{{ picture.engine === 'openrouter' ? ' and its selected provider' : '' }} when you press Draw. The chat itself is not.</p>
      </template>
    </section>

    <section v-if="picture.engine === 'novelai'" class="card">
      <div class="setting">
        <div class="setting-text"><span class="setting-title">NovelAI model</span><span class="hint">Curated learned from selected images. Full covers more styles and subjects. Same price.</span></div>
        <SegmentedControl v-model="model" :options="models" label="NovelAI model" />
      </div>
    </section>

    <section v-if="picture.engine === 'openrouter'" class="card">
      <label class="setting-text" for="image-model"><span class="setting-title">Image model</span><span class="hint">Only models that accept both a scene description and an avatar are listed. Seedream 4.5 is a starting point for realistic scenes; compare the results with your own avatars.</span></label>
      <select id="image-model" class="field" :value="picture.openrouterModel" :disabled="!imageModels.length || checking" @change="chooseModel">
        <option v-if="!imageModels.some(item => item.id === picture.openrouterModel)" :value="picture.openrouterModel" disabled>{{ picture.openrouterModel }}{{ connected ? ' — unavailable' : ' — connect to load models' }}</option>
        <option v-for="item in imageModels" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <div class="setting style-setting">
        <div class="setting-text"><span class="setting-title">Rendering</span><span class="hint">Like the avatar follows its style. Realistic asks for a photograph; Anime asks for an illustration. The avatar still guides the character's features.</span></div>
        <SegmentedControl v-model="style" :options="styles" label="Picture rendering" />
      </div>
      <p v-if="quote?.currency === 'usd'" class="notice">{{ quote.amount === null ? 'Variable price per generation.' : `Estimated $${quote.amount.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} per image with an avatar.` }} {{ quote.detail }}</p>
      <p v-if="quoteError" class="notice error">{{ quoteError }} <button type="button" class="link" @click="loadPrice">Try again</button></p>
      <p class="hint"><a :href="modelUrl" target="_blank" rel="noreferrer">Model details and rates<ExternalLink :size="12" /></a> Availability, content rules and prices depend on the model and provider. The actual cost is saved with the image when OpenRouter reports it.</p>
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

<style scoped>
.style-setting { flex-wrap: wrap; }
select { width: 100%; }
</style>
