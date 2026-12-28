<script setup lang="ts">
import { Check, ExternalLink, ImageOff, Images, Monitor, Lock, Palette, Camera } from '@lucide/vue'
import { comfyAddress, comfyModel, paidInDollars, pictureCost, pictureDestination, pictureModel, pictureRates, pictureService } from '@shared/providers'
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
/** OpenRouter and NanoGPT: a list of models, a rendering, a price in dollars. */
const choosesModel = computed(() => paidInDollars(picture.value.engine))
const local = computed(() => picture.value.engine === 'comfyui')
const comfy = computed(() => comfyModel(picture.value))
const device = computed(() => status.value?.ok && status.value.engine === 'comfyui' ? status.value : null)
const imageModel = computed(() => pictureModel(picture.value))
const imageModels = computed(() => status.value?.ok && 'models' in status.value ? status.value.models : [])
const standardModels = computed(() => imageModels.value.filter((item) => !item.uncensored))
const uncensoredModels = computed(() => imageModels.value.filter((item) => item.uncensored))
const left = computed(() => account.value ? Math.floor(account.value.anlas / pictureCost(account.value, true)) : 0)

async function check(): Promise<void> {
  const token = typedKey.value.trim()
  if (!token && !hasSavedKey.value && !local.value) return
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
    if (result.ok && 'models' in result) await loadPrice()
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
  if (!imageModel.value) return // No model picked.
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

/** The address of ComfyUI, as it is being typed. Saved when it is checked. */
const address = ref(picture.value.comfyUrl)
async function checkAddress(): Promise<void> {
  const whole = comfyAddress(address.value)
  if (!whole) {
    status.value = { ok: false, error: 'This is not an address. It looks like 192.168.1.20:8188.' }
    return
  }
  address.value = whole
  await settingsStore.update({ picture: { comfyUrl: whole } })
  await check()
}

const models: { value: PictureModel; label: string }[] = [{ value: 'curated', label: 'Curated' }, { value: 'full', label: 'Full' }]
const model = computed({ get: () => picture.value.model, set: (value) => void settingsStore.update({ picture: { model: value } }) })
const styles: { value: PictureStyle; label: string }[] = [{ value: 'avatar', label: 'Like the avatar' }, { value: 'realistic', label: 'Realistic' }, { value: 'anime', label: 'Anime' }]
const style = computed({ 
  get: () => local.value ? picture.value.comfyStyle : picture.value.engine === 'nanogpt' ? picture.value.nanogptStyle : picture.value.openrouterStyle,
  set: (value) => void chooseStyle(value),
})
async function chooseStyle(value: PictureStyle): Promise<void> {
  const before = comfy.value.key
  await settingsStore.update({ picture: local.value ? { comfyStyle: value } : picture.value.engine === 'nanogpt' ? { nanogptStyle: value } : { openrouterStyle: value } })
  // Another model draws: does ComfyUI have it too?
  if (local.value && comfy.value.key !== before) await check()
}
async function chooseModel(event: Event): Promise<void> {
  const id = (event.target as HTMLSelectElement).value
  await settingsStore.update({ picture: picture.value.engine === 'nanogpt' ? { nanogptModel: id } : { openrouterModel: id } })
  await loadPrice()
}
const modelUrl = computed(() => picture.value.engine === 'openrouter'
  ? `https://openrouter.ai/${imageModel.value.split('/').map(encodeURIComponent).join('/')}`
  : pictureRates(picture.value.engine))
const missingModel = computed(() => {
  if (!imageModel.value) return connected.value ? 'Choose a model' : 'Connect to load models'
  return `${imageModel.value}${connected.value ? ' — unavailable' : ' — connect to load models'}`
})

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
        <label class="option" :class="{ selected: local }">
          <input type="radio" class="sr-only" name="picture" :checked="local" @change="choose('comfyui')" />
          <span class="radio" /><span class="icon"><Monitor :size="18" /></span>
          <span class="option-text"><span class="option-title">ComfyUI</span><span class="option-description">Free, on this computer or another one of yours with a good graphics card. For those who already use ComfyUI.</span></span>
          <span v-if="local && connected" class="pill ok"><Check :size="13" />Connected</span>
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
        <label class="option" :class="{ selected: picture.engine === 'nanogpt' }">
          <input type="radio" class="sr-only" name="picture" :checked="picture.engine === 'nanogpt'" @change="choose('nanogpt')" />
          <span class="radio" /><span class="icon"><Images :size="18" /></span>
          <span class="option-text"><span class="option-title">NanoGPT</span><span class="option-description">Standard and uncensored image models that accept your avatar. Paid as you go.</span></span>
          <span v-if="picture.engine === 'nanogpt' && connected" class="pill ok"><Check :size="13" />Connected</span>
        </label>
      </div>

      <template v-if="picture.engine !== 'off'">
        <div v-if="local" class="details">
          <p class="hint">
            <template v-if="comfy.key === 'anima'">Anime pictures are drawn with <strong>Anima Turbo</strong>. In ComfyUI, open the template <strong>Anima Base v1</strong> once to download its files, and add the node <strong>Anima Ref Adapter</strong>, which draws from the avatar. For finer details, also put the LoRA <strong>anima-highres-aesthetic-boost</strong> in models/loras: the app uses it when it is there.</template>
            <template v-else>The app draws with <strong>Qwen-Image-2.1 Turbo</strong>. In ComfyUI, open the template <strong>Qwen Image 2.1 Turbo: Image Edit</strong> once to download its files.</template>
            If ComfyUI is on another computer, start it with <strong>--listen</strong>, on your home network only: it has no password.
            <a :href="comfy.guideUrl" target="_blank" rel="noreferrer">Guide<ExternalLink :size="12" /></a>
          </p>
          <div class="address">
            <input v-model="address" class="field mono" type="text" spellcheck="false" aria-label="Address of ComfyUI" placeholder="192.168.1.20:8188" @keydown.enter="checkAddress" />
            <button type="button" class="btn" :disabled="checking" @click="checkAddress">Connect</button>
          </div>
        </div>
        <div v-else class="details">
          <p v-if="picture.engine === 'novelai'" class="hint">On NovelAI's stories page, open the settings, then <strong>Account → Get Persistent API Token</strong>. A new token replaces the one before.</p>
          <p v-else class="hint">Create {{ picture.engine === 'openrouter' ? 'an' : 'a' }} {{ service.name }} API key and add credits to your account. You can paste the same key you use for chat; this copy is saved separately for pictures.</p>
          <p class="hint"><a :href="service.keyUrl" target="_blank" rel="noreferrer">Open {{ service.name }}<ExternalLink :size="12" /></a></p>
          <ApiKeyField v-model="typedKey" :saved="hasSavedKey" :persistent="keys.persistent" :checking="checking" :placeholder="service.keyPlaceholder" @check="check" @remove="removeKey" />
        </div>
        <p v-if="!keys.persistent && !local" class="notice">This computer has no secure place to keep keys, so yours is only kept until you quit the app.</p>
        <div aria-live="polite">
          <p v-if="checking" class="notice">Asking {{ service.name }}…</p>
          <p v-else-if="status && !status.ok" class="notice error">{{ status.error }} <button type="button" class="link" @click="check">Try again</button></p>
          <p v-else-if="device" class="notice">Ready to draw{{ device.device ? ` with ${device.device}` : '' }}. The first picture takes longer: ComfyUI loads the model.</p>
          <p v-else-if="account" class="notice">
            {{ account.anlas.toLocaleString('en') }} Anlas left: about {{ left.toLocaleString('en') }} pictures with an avatar.
            {{ account.opus ? 'With Opus, about 5 Anlas per picture for the reference.' : 'Without Opus, about 25 Anlas per picture.' }}
          </p>
          <p v-else-if="status?.ok && 'models' in status" class="notice">
            {{ status.balanceUsd === null ? 'Connected. The remaining budget is not available for this key.' : `$${status.balanceUsd.toFixed(2)} available ${status.engine === 'openrouter' ? 'within your account and key budget' : 'on your account'}.` }}
          </p>
        </div>
        <p class="privacy leaves"><Lock :size="13" />The description and avatar are sent to {{ pictureDestination(picture) }} when you press Draw. The chat itself is not.</p>
      </template>
    </section>

    <section v-if="local" class="card">
      <div class="setting style-setting">
        <div class="setting-text"><span class="setting-title">Rendering</span><span class="hint">Anime is drawn by Anima, from keywords and what the character is doing. The two others are drawn by Qwen, from sentences, in the shape of the avatar.</span></div>
        <SegmentedControl v-model="style" :options="styles" label="Picture rendering" />
      </div>
    </section>

    <section v-if="picture.engine === 'novelai'" class="card">
      <div class="setting">
        <div class="setting-text"><span class="setting-title">NovelAI model</span><span class="hint">Curated learned from selected images. Full covers more styles and subjects. Same price.</span></div>
        <SegmentedControl v-model="model" :options="models" label="NovelAI model" />
      </div>
    </section>

    <section v-if="choosesModel" class="card">
      <label class="setting-text" for="image-model"><span class="setting-title">Image model</span><span class="hint">Only models that accept both a scene description and an avatar are listed. {{ picture.engine === 'openrouter' ? 'Seedream 4.5 is a starting point for realistic scenes; compare the results with your own avatars.' : 'Vidu Q2 Reference is a starting point, for realistic pictures as well as anime. NanoGPT itself says which ones are uncensored. Some may not be offered in your country.' }}</span></label>
      <select id="image-model" class="field" :value="imageModel" :disabled="!imageModels.length || checking" @change="chooseModel">
        <option v-if="!imageModels.some(item => item.id === imageModel)" :value="imageModel" disabled>{{ missingModel }}</option>
        <template v-if="uncensoredModels.length">
          <optgroup v-if="standardModels.length" label="Standard">
            <option v-for="item in standardModels" :key="item.id" :value="item.id">{{ item.name }}</option>
          </optgroup>
          <optgroup label="Uncensored">
            <option v-for="item in uncensoredModels" :key="item.id" :value="item.id">{{ item.name }}</option>
          </optgroup>
        </template>
        <template v-else>
          <option v-for="item in imageModels" :key="item.id" :value="item.id">{{ item.name }}</option>
        </template>
      </select>
      <div class="setting style-setting">
        <div class="setting-text"><span class="setting-title">Rendering</span><span class="hint">Like the avatar follows its style. Realistic asks for a photograph; Anime asks for an illustration. The avatar still guides the character's features.</span></div>
        <SegmentedControl v-model="style" :options="styles" label="Picture rendering" />
      </div>
      <p v-if="quote?.currency === 'usd'" class="notice">{{ quote.amount === null ? 'Variable price per generation.' : `Estimated $${quote.amount.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} per image with an avatar.` }} {{ quote.detail }}</p>
      <p v-if="quoteError" class="notice error">{{ quoteError }} <button type="button" class="link" @click="loadPrice">Try again</button></p>
      <p class="hint"><a :href="modelUrl" target="_blank" rel="noreferrer">Model details and rates<ExternalLink :size="12" /></a> Availability, content rules and prices depend on the model and provider. The actual cost is saved with the image when {{ service.name }} reports it.</p>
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
.address { display: flex; gap: 10px; }
.address .field { flex: 1; }
select { width: 100%; }
</style>
