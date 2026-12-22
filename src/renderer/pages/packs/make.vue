<script setup lang="ts">
import { Camera, Check, Globe, Plus, Sparkles, Square, Trash2, X } from '@lucide/vue'
import { MAX_PACK_CHARACTERS, MAX_PACK_SCENES, MAX_SCENE_CHARACTERS, readScene } from '@core/packs/pack'
import type { Character, LorebookEntry, StoryPack } from '@shared/types'

// A new story (a "story pack" in the code): who is in it, how it begins, what they all know,
// and beside them the story as the others will see it. Only two characters and a name are
// needed. Saving keeps it in the library, ready to be played; "Share" on its page makes the file.

const route = useRoute('/packs/make')
const router = useRouter()
const packsStore = usePacksStore()
const charactersStore = useCharactersStore()
const worldsStore = useWorldsStore()
const settingsStore = useSettingsStore()
const chatStore = useChatStore()
const characterEditor = useCharacterEditor()
const { confirm } = useConfirm()
const toast = useToast()

interface SceneDraft {
  /** For the list on screen; a saved scene has its own id besides. */
  key: string
  id: string | null
  title: string
  text: string
  members: string[]
  /** The title the model gave it: another scene written in its place gets another one. */
  givenTitle?: string
  /** The chat it was taken from, with "Save as a story". */
  chatId?: string
}

/** The pack being edited; null for a new one. */
const editing = computed<StoryPack | null>(() => (typeof route.query.id === 'string' ? packsStore.find(route.query.id) : null))
const start = editing.value?.own ? editing.value : null

/**
 * "Save as a story", in a chat with several characters: who is there and how it began are
 * filled in. The scenario its first character came with was part of that beginning: it
 * becomes a note, always sent, since a story does not use the scenarios of the cards.
 */
function fromChat(): { members: string[]; scene: SceneDraft | null; notes: LorebookEntry[] } | null {
  const chat = chatStore.activeChat
  if (start || !chat || route.query.chat !== chat.id) return null
  const cast = chat.members.map((member) => member.characterId).filter((id) => charactersStore.characters.some((character) => character.id === id))
  const owner = charactersStore.characters.find((character) => character.id === chat.characterId)
  // Whoever plays it next has a name of their own.
  const persona = settingsStore.persona.name.trim()
  const anyone = (text: string): string => (persona ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${persona.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'), '{{user}}') : text)
  const first = chatStore.messages[0]?.role === 'assistant' ? chatStore.messages[0] : undefined
  const teller = first?.characterId ?? chat.characterId
  const scenario = chat.ownScene ? '' : (owner?.scenario.trim() ?? '')
  return {
    members: cast,
    scene: first ? { key: crypto.randomUUID(), id: null, title: '', text: anyone(first.content), members: [teller, ...cast.filter((id) => id !== teller)], chatId: chat.id } : null,
    notes: scenario && owner ? [{ ...newLoreEntry(), name: 'How things stand', constant: true, content: scenario.replace(/\{\{\s*char\s*\}\}/gi, () => owner.name) }] : [],
  }
}
const taken = fromChat()

const name = ref(start?.name ?? '')
const line = ref(start?.line ?? '')
const author = ref(start?.author ?? '')
const notes = ref<LorebookEntry[]>(toPlain(start?.notes ?? taken?.notes ?? []))
const members = ref<string[]>(start?.members.map((member) => member.key) ?? taken?.members ?? [])
const scenes = ref<SceneDraft[]>(start?.scenes.map((scene) => ({ key: scene.id, id: scene.id, title: scene.title, text: scene.text, members: [...scene.members] })) ?? (taken?.scene ? [taken.scene] : []))

/** The picture chosen here; null: the one there was is taken away; undefined: nothing changed. */
const cover = ref<{ bytes: Uint8Array; url: string } | null | undefined>(undefined)
const coverUrl = computed(() => (cover.value === undefined ? start?.coverUrl : cover.value?.url))

const snapshot = (): string => JSON.stringify([name.value, line.value, author.value, members.value, notes.value, scenes.value])
const untouched = snapshot()
const isDirty = (): boolean => cover.value !== undefined || snapshot() !== untouched

// --- Who is in it ------------------------------------------------------------------

const search = ref('')
/** So many are offered at first, when there are clearly more: the others come with a button, or by name. */
const OFFERED = 14
const A_FEW_MORE = 4
const showAll = ref(false)
// The order stays what it is when the page opens: a character does not move when picked.
const everyone = charactersStore.ordered.map((character) => character.id)
const isLong = everyone.length > OFFERED + A_FEW_MORE
const byId = (id: string): Character | undefined => charactersStore.characters.find((character) => character.id === id)
const cast = computed(() => members.value.map(byId).filter((character) => character !== undefined))

const offered = computed(() => {
  const words = search.value.trim().toLowerCase()
  const all = everyone.map(byId).filter((character) => character !== undefined)
  if (words) return all.filter((character) => character.name.toLowerCase().includes(words) || character.tags.some((tag) => tag.toLowerCase().includes(words)))
  if (showAll.value || !isLong) return all
  return all.filter((character, index) => index < OFFERED || members.value.includes(character.id))
})

// A story begins somewhere: its first scene is there to be written as soon as two are chosen.
watch(
  () => members.value.length,
  (size) => {
    const [scene] = scenes.value
    if (start || size < 2) return
    if (!scene) addScene()
    else if (scenes.value.length === 1 && !scene.text.trim() && scene.members.length < MAX_SCENE_CHARACTERS) scene.members = members.value.slice(0, MAX_SCENE_CHARACTERS)
  },
)

function toggle(id: string): void {
  if (!members.value.includes(id)) {
    if (members.value.length < MAX_PACK_CHARACTERS) members.value.push(id)
    return
  }
  members.value = members.value.filter((member) => member !== id)
  for (const scene of scenes.value) scene.members = scene.members.filter((member) => member !== id)
}

// --- What they all know -------------------------------------------------------------

const worlds = computed(() =>
  worldsStore.worlds
    .map((world) => ({ world, inside: cast.value.filter((character) => character.worldId === world.id) }))
    .filter(({ inside }) => inside.length > 0),
)
/** A note is being written by the model. */
const noteBusy = ref(false)
const noteSubject = () => ({
  characters: cast.value.map(({ name: called, tagline, description, personality }) => ({ name: called, tagline, description, personality })),
  shared: true,
  known: worlds.value.flatMap(({ world }) => world.entries.filter((entry) => entry.enabled).map((entry) => entry.content)),
  scenes: scenes.value.map((scene) => scene.text),
})
const together = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const namesOf = (list: Character[]): string => together(list.map((character) => character.name))

function editWorld(inside: Character[]): void {
  const character = byId(inside[0]!.id)
  if (character) characterEditor.openAtWorld(character)
}

// A pack is most often named after its world: proposed until the user types a name.
const nameTyped = ref(Boolean(start))
watch(
  () => (worlds.value.length === 1 ? worlds.value[0]!.world.name : ''),
  (world) => {
    if (!nameTyped.value) name.value = world
  },
)

// --- How it can start ---------------------------------------------------------------

function addScene(): void {
  scenes.value.push({ key: crypto.randomUUID(), id: null, title: '', text: '', members: members.value.slice(0, MAX_SCENE_CHARACTERS) })
}

function toggleInScene(scene: SceneDraft, id: string): void {
  if (scene.members.includes(id)) scene.members = scene.members.filter((member) => member !== id)
  else if (scene.members.length < MAX_SCENE_CHARACTERS) scene.members.push(id)
}

function speakFirst(scene: SceneDraft, id: string): void {
  scene.members = [id, ...scene.members.filter((member) => member !== id)]
}

async function removeScene(scene: SceneDraft): Promise<void> {
  if (scene.text.trim()) {
    const sure = await confirm({ title: `Remove ${scene.title.trim() ? `“${scene.title.trim()}”` : 'this scene'}?`, message: 'What is written in it is lost once you save the story.', confirmLabel: 'Remove scene' })
    if (!sure) return
  }
  scenes.value = scenes.value.filter((item) => item.key !== scene.key)
}

// "Write one for me": the first message of a scene, from who is in it and what they know.

const modelName = computed(() => settingsStore.connection.model || 'The model')
const writing = ref<{ key: string; id: string } | null>(null)
const written = ref<{ key: string; before: { title: string; text: string } } | null>(null)
const sceneProblem = ref<{ key: string; text: string } | null>(null)

async function writeScene(scene: SceneDraft): Promise<void> {
  if (writing.value || scene.members.length === 0) return
  const id = crypto.randomUUID()
  const before = { title: scene.title, text: scene.text }
  const ownTitle = scene.title === scene.givenTitle ? '' : scene.title.trim()
  writing.value = { key: scene.key, id }
  written.value = null
  sceneProblem.value = null
  let received = ''
  const showIt = (text: string): void => {
    const read = readScene(text)
    if (!ownTitle) scene.title = scene.givenTitle = read.title // A title the user gave is kept.
    scene.text = read.text
  }
  const stopListening = window.api.chat.onEvent((event) => {
    if (event.requestId !== id || event.type !== 'text') return
    received += event.delta
    showIt(received)
  })
  try {
    const outcome = await window.api.packs.writeScene({
      requestId: id,
      title: ownTitle,
      members: toPlain(scene.members),
      notes: notes.value.filter((entry) => entry.enabled && entry.content.trim()).map((entry) => entry.content),
      others: scenes.value.filter((item) => item.key !== scene.key).map((item) => item.title),
    })
    if (outcome.text) showIt(outcome.text)
    if (readScene(outcome.text).text) {
      written.value = { key: scene.key, before }
    } else {
      Object.assign(scene, before)
      if (outcome.status !== 'stopped') sceneProblem.value = { key: scene.key, text: outcome.error ?? `${modelName.value} did not write a scene. Try again.` }
    }
  } catch (error) {
    Object.assign(scene, before)
    sceneProblem.value = { key: scene.key, text: describeError(error) }
  } finally {
    stopListening()
    writing.value = null
  }
}
function stopWriting(): void {
  if (writing.value) window.api.chat.cancel(writing.value.id)
}
function undoScene(scene: SceneDraft): void {
  if (written.value?.key === scene.key) Object.assign(scene, written.value.before)
  written.value = null
}

// --- The pack itself ----------------------------------------------------------------

const fileInput = ref<HTMLInputElement | null>(null)
async function onCover(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    cover.value = await pictureToPng(file)
    problem.value = ''
  } catch (error) {
    problem.value = describeError(error)
  }
}

const preview = computed(() => ({
  coverUrl: coverUrl.value ?? undefined,
  members: cast.value.map((character) => ({ key: character.id, name: character.name, tagline: character.tagline, portraitUrl: character.portraitUrl, openings: 1, firstMessage: '', characterId: character.id })),
}))
const count = (number: number, what: string): string => `${number} ${what}${number === 1 ? '' : 's'}`
/** What they know: written here, and in the worlds that come along. */
const noteCount = computed(() => notes.value.filter(isWrittenEntry).length + worlds.value.reduce((total, { world }) => total + world.entries.length, 0))
const summary = computed(() => {
  const parts = [count(cast.value.length, 'character'), ...(noteCount.value > 0 ? [count(noteCount.value, 'note')] : []), ...(readyScenes.value.length > 0 ? [count(readyScenes.value.length, 'scene')] : [])]
  return `In the story: ${parts.join(', ')}.`
})

// --- Saving -------------------------------------------------------------------------

const problem = ref('')
const busy = ref(false)
async function saving(run: () => Promise<unknown>): Promise<void> {
  if (busy.value) return
  busy.value = true
  problem.value = ''
  try {
    await run()
  } catch (error) {
    problem.value = describeError(error)
  } finally {
    busy.value = false
  }
}

const readyScenes = computed(() => scenes.value.filter((scene) => scene.text.trim() && scene.members.length > 0))
/** What is still missing, said beside the button rather than after a click. */
const needed = computed(() => (cast.value.length < 2 ? 'Choose at least two characters.' : !name.value.trim() ? 'Give the story a name.' : ''))

let leaving = false
function save(): Promise<void> {
  return saving(async () => {
    const saved = await packsStore.save(
      {
        id: start?.id ?? null,
        name: name.value,
        line: line.value,
        author: author.value,
        members: members.value,
        notes: notes.value.filter(isWrittenEntry),
        scenes: readyScenes.value.map(({ id, title, text, members: inScene, chatId }) => ({ id, title, text, members: inScene, chatId })),
      },
      cover.value === undefined ? undefined : (cover.value?.bytes ?? null),
    )
    leaving = true
    toast.show(`${saved.name} is saved`)
    await router.replace(`/packs/${saved.id}`)
  })
}

const cancel = (): Promise<unknown> => router.push(start ? `/packs/${start.id}` : taken ? '/' : '/library')
onBeforeRouteLeave(async () => {
  if (leaving || !isDirty()) return true
  return confirm({ title: 'Discard your changes?', message: start ? `What you changed in ${start.name} has not been saved.` : 'This story has not been saved.', confirmLabel: 'Discard changes' })
})
onBeforeUnmount(() => {
  stopWriting()
  if (cover.value) URL.revokeObjectURL(cover.value.url)
})
</script>

<template>
  <div class="screen">
    <header class="top">
      <div class="top-text">
        <h1 class="title-serif">{{ start ? `Edit ${start.name}` : 'New story' }}</h1>
        <p class="hint">Put your characters in the same story. Play it as often as you like, or send it to someone as one file.</p>
      </div>
      <p v-if="problem || needed" class="needed" :class="{ problem }" role="status">{{ problem || needed }}</p>
      <button type="button" class="btn" @click="cancel">Cancel</button>
      <button type="button" class="btn btn-primary" :disabled="busy || Boolean(needed) || writing !== null || noteBusy" @click="save">Save the story</button>
    </header>

    <div class="columns">
      <main class="steps">
        <section aria-labelledby="q-who">
          <div class="heading">
            <h2 id="q-who" class="title-serif">Who is in it?</h2>
            <SearchField v-if="everyone.length > OFFERED" v-model="search" class="search" placeholder="Search your characters" label="Search your characters" />
          </div>
          <div class="chips">
            <button
              v-for="character in offered"
              :key="character.id"
              type="button"
              class="chip"
              :aria-pressed="members.includes(character.id)"
              :disabled="!members.includes(character.id) && members.length >= MAX_PACK_CHARACTERS"
              @click="toggle(character.id)"
            >
              <CharacterAvatar :name="character.name" :src="character.portraitUrl" :size="28" round />
              <span class="chip-name">{{ character.name }}</span>
              <Check v-if="members.includes(character.id)" :size="14" :stroke-width="2.6" />
            </button>
            <button v-if="isLong && !search.trim()" type="button" class="chip more" :aria-expanded="showAll" @click="showAll = !showAll">
              {{ showAll ? 'Show fewer' : `Show all ${everyone.length} characters` }}
            </button>
            <p v-if="offered.length === 0" class="hint">{{ everyone.length === 0 ? 'You have no characters yet.' : 'No character by that name.' }}</p>
          </div>
        </section>

        <section v-if="cast.length > 0" aria-labelledby="q-start">
          <div class="heading">
            <h2 id="q-start" class="title-serif">How does it begin?</h2>
            <span class="hint">The first message of the chat, with several of them there. Add more scenes to have several ways to begin.</span>
          </div>

          <div v-for="scene in scenes" :key="scene.key" class="box scene">
            <div class="scene-top">
              <input v-model="scene.title" class="field scene-title" type="text" maxlength="80" placeholder="Name of the scene" aria-label="Name of the scene" :disabled="writing?.key === scene.key" />
              <button type="button" class="icon" :aria-label="`Remove ${scene.title || 'this scene'}`" title="Remove scene" :disabled="writing?.key === scene.key" @click="removeScene(scene)">
                <Trash2 :size="15" :stroke-width="2" />
              </button>
            </div>
            <div class="chips in-scene" role="group" aria-label="Who is in this scene">
              <button
                v-for="character in cast"
                :key="character.id"
                type="button"
                class="chip small"
                :aria-pressed="scene.members.includes(character.id)"
                :disabled="writing?.key === scene.key || (!scene.members.includes(character.id) && scene.members.length >= MAX_SCENE_CHARACTERS)"
                :title="!scene.members.includes(character.id) && scene.members.length >= MAX_SCENE_CHARACTERS ? `A chat can hold ${MAX_SCENE_CHARACTERS} characters` : undefined"
                @click="toggleInScene(scene, character.id)"
              >
                <CharacterAvatar :name="character.name" :src="character.portraitUrl" :size="22" round />
                <span class="chip-name">{{ character.name }}</span>
                <Check v-if="scene.members.includes(character.id)" :size="12" :stroke-width="2.6" />
              </button>
            </div>
            <textarea
              v-model="scene.text"
              class="field scene-text"
              rows="6"
              aria-label="First message"
              placeholder="The first message of the chat. Where they are, what is going on, and what you have to answer."
              :readonly="writing?.key === scene.key"
            />
            <div class="scene-foot">
              <button v-if="writing?.key === scene.key" type="button" class="btn btn-small" @click="stopWriting"><Square :size="10" :stroke-width="2.6" />Stop</button>
              <button
                v-else
                type="button"
                class="btn btn-small"
                :disabled="writing !== null || noteBusy || scene.members.length === 0 || chatStore.isBusy || !settingsStore.connection.model"
                :title="settingsStore.connection.model ? `${modelName} writes the first message, from who is in the scene` : 'Choose a model in Settings first'"
                @click="writeScene(scene)"
              >
                <Sparkles :size="13" :stroke-width="2" />{{ scene.text.trim() ? 'Write another one' : 'Write one for me' }}
              </button>
              <button v-if="written?.key === scene.key" type="button" class="undo" @click="undoScene(scene)">Undo</button>
              <label v-if="scene.members.length > 1" class="first hint">
                Speaks first
                <select :value="scene.members[0]" @change="speakFirst(scene, ($event.target as HTMLSelectElement).value)">
                  <option v-for="id in scene.members" :key="id" :value="id">{{ byId(id)?.name }}</option>
                </select>
              </label>
            </div>
            <p v-if="sceneProblem?.key === scene.key" class="problem" role="alert">{{ sceneProblem.text }}</p>
            <p v-else-if="scene.members.length === 0" class="hint">Choose who is in this scene.</p>
          </div>

          <button v-if="scenes.length < MAX_PACK_SCENES" type="button" class="btn add-scene" @click="addScene"><Plus :size="14" :stroke-width="2" />{{ scenes.length === 0 ? 'Add a scene' : 'Add another scene' }}</button>
        </section>

        <section v-if="cast.length > 0" aria-labelledby="q-know">
          <div class="heading">
            <h2 id="q-know" class="title-serif">What do they all know?</h2>
            <span class="hint">Optional. Places, people, what happened. Only true in this story: your characters stay as they are.</span>
          </div>
          <LorebookEditor v-model="notes" empty="Nothing yet. Start with a place everyone knows." :subject="noteSubject" @writing="(busyNow) => (noteBusy = busyNow)" />
          <!-- What they share already, in the library: it comes along without being asked -->
          <p v-for="{ world, inside } in worlds" :key="world.id" class="shared hint">
            <Globe :size="14" :stroke-width="1.8" />
            <span>{{ namesOf(inside) }} already {{ inside.length === 1 ? 'knows' : 'share' }} the world “{{ world.name }}”. It comes along by itself.</span>
            <button type="button" class="undo" :aria-label="`Edit ${world.name}`" @click="editWorld(inside)">Edit it</button>
          </p>
        </section>
      </main>

      <aside class="preview" aria-label="The story">
        <div class="card">
          <div class="card-face">
            <PackStrip v-if="cast.length > 0 || coverUrl" class="front" :pack="preview" :letters="26" />
            <span v-else class="empty hint">The characters you choose show here</span>
            <div class="cover-actions">
              <button type="button" class="btn btn-small" @click="fileInput?.click()"><Camera :size="13" :stroke-width="2" />{{ coverUrl ? 'Change' : 'Choose a cover' }}</button>
              <button v-if="coverUrl" type="button" class="btn btn-small" aria-label="Remove the cover" title="Remove the cover" @click="cover = null"><X :size="13" :stroke-width="2.2" /></button>
            </div>
          </div>
          <input ref="fileInput" class="sr-only" type="file" accept="image/*" tabindex="-1" aria-hidden="true" @change="onCover" />
          <div class="card-body">
            <label><span class="hint">Name of the story</span><input v-model="name" class="field name" type="text" maxlength="80" placeholder="The Cinder Sea" @input="nameTyped = true" /></label>
            <label><span class="hint">In a sentence, optional</span><textarea v-model="line" class="field" rows="3" maxlength="240" placeholder="What it is about" /></label>
            <label><span class="hint">Made by, optional</span><input v-model="author" class="field" type="text" maxlength="60" placeholder="Your name or pseudonym" /></label>
          </div>
        </div>
        <p v-if="cast.length > 0" class="hint">{{ summary }} Your chats and your persona are never in it.</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.screen {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.top {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 32px 18px;
}
.top-text {
  flex: 1;
  min-width: 0;
}
h1 {
  overflow: hidden;
  font-size: 34px;
  line-height: 1.15;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.hint {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--text-dim);
}
.needed {
  max-width: 260px;
  font-size: 12.5px;
  text-align: right;
  color: var(--text-muted);
}
.problem {
  font-size: 12.5px;
  color: var(--danger-text);
}

.columns {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
}
.steps {
  display: flex;
  flex-direction: column;
  gap: 28px;
  padding: 6px 28px 32px 32px;
  overflow-y: auto;
}
.steps > * {
  flex-shrink: 0;
}
.heading {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 12px;
}
h2 {
  font-size: 22px;
}
.search {
  width: 240px;
  margin-left: auto;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 260px;
  height: 40px;
  padding: 0 14px 0 6px;
  background: transparent;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  color: var(--text-muted);
}
.chip-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.chip svg {
  flex-shrink: 0;
  color: var(--accent-soft);
}
.chip:hover:not(:disabled) {
  border-color: var(--border-hover);
  color: var(--text);
}
.chip[aria-pressed='true'] {
  background: var(--accent-bg);
  border-color: var(--accent-strong);
  color: var(--text);
}
.chip.more {
  padding: 0 16px;
  border-style: dashed;
  color: var(--accent-text);
  font-weight: 600;
}
.chip.small {
  height: 32px;
  padding: 0 11px 0 5px;
  font-size: 12.5px;
}

.box {
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-xl);
}

.shared {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.shared svg {
  flex-shrink: 0;
  color: var(--accent-soft);
}

.scene {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
  padding: 14px 16px;
}
.scene-top,
.scene-foot {
  display: flex;
  align-items: center;
  gap: 10px;
}
.scene-title {
  height: 38px;
  font-size: 15px;
  font-weight: 600;
}
.icon {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  background: none;
  border: none;
  border-radius: 50%;
  color: var(--text-dim);
}
.icon:hover:not(:disabled) {
  background: var(--danger-bg);
  color: var(--danger-text);
}
.scene-text {
  font-family: var(--font-prose);
  font-size: 16px;
}
.undo {
  padding: 0;
  background: none;
  border: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-text);
}
.first {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.first select {
  max-width: 180px;
  height: 30px;
  padding: 0 10px;
  background: var(--bg-field);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-pill);
  color: var(--text);
}
.first option {
  background: var(--bg-panel);
}

.preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px 32px 32px 0;
  overflow-y: auto;
}
.preview > * {
  flex-shrink: 0;
}
.card {
  background: var(--bg-card);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-panel);
  overflow: hidden;
}
.card-face {
  position: relative;
  height: 190px;
  display: flex;
  background: var(--bg-sunken);
}
.front {
  flex: 1;
}
.empty {
  margin: auto;
  padding-bottom: 30px;
}
.cover-actions {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  gap: 6px;
}
.card-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}
.card-body label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.card-body textarea {
  resize: none;
}
.name {
  height: 42px;
  font-family: var(--font-display);
  font-size: 20px;
}
</style>
