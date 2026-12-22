<script setup lang="ts">
import { ChevronRight, Globe, Lock, Plus, Sparkles, Square, Trash2, Upload } from '@lucide/vue'
import { parseJsonBytes, parseLorebookFile } from '@core/cards/parseCard'
import { readNote, type NoteSubject } from '@core/cards/writeNote'
import type { LorebookEntry } from '@shared/types'

// The "Lorebook" tab of the character editor: the list of a character's lore entries.
// Each entry is a note about the character's world, sent to the model only while one
// of its keywords comes up in the chat. One entry is unfolded at a time.
//
// An entry from another app can carry settings this editor does not show (a second
// set of keywords, a position, an order). They are left as they are.

const entries = defineModel<LorebookEntry[]>({ required: true })

const props = defineProps<{
  /** What to say when there is no note yet. */
  empty: string
  /**
   * Each note can be passed on: "share" a note of the character's own with their world, or
   * "keep" one of the world for this character alone. Left out: it cannot.
   */
  pass?: 'share' | 'keep'
  /** What the button that passes a note on says. */
  passLabel?: string
  /**
   * What the model reads to write a note here: who knows it, and how their story begins.
   * Asked when it is needed. Left out: nothing is written for the user.
   */
  subject?: () => Pick<NoteSubject, 'characters' | 'shared' | 'scenes'> & { /** Notes they know from elsewhere. */ known?: string[] }
}>()
const emit = defineEmits<{
  pass: [index: number]
  /** The model is writing a note, or no longer is: not the moment to save. */
  writing: [busy: boolean]
}>()

/** A note that goes elsewhere: the list folds, its places have changed. */
function passOn(index: number): void {
  openIndex.value = null
  emit('pass', index)
}

/** The entry that is unfolded, by its place in the list. */
const openIndex = ref<number | null>(null)
const problem = ref('')
const root = ref<HTMLElement | null>(null)

function toggle(index: number): void {
  openIndex.value = openIndex.value === index ? null : index
}

async function add(): Promise<void> {
  entries.value.push(newLoreEntry())
  openIndex.value = entries.value.length - 1
  await nextTick()
  root.value?.querySelector<HTMLInputElement>('.entry.open input[type=text]')?.focus()
}

function remove(index: number): void {
  if (writing.value?.entry === entries.value[index]) stop()
  entries.value.splice(index, 1)
  if (openIndex.value === index) openIndex.value = null
  else if (openIndex.value !== null && openIndex.value > index) openIndex.value--
}

/** "harbor,  reef , " -> ["harbor", "reef"] */
function saveKeys(entry: LorebookEntry, event: Event): void {
  entry.keys = (event.target as HTMLInputElement).value
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
}

/** What a folded entry shows: its title, or else its keywords. */
function summary(entry: LorebookEntry): string {
  return entry.name.trim() || entry.keys.join(', ') || (entry.constant ? 'Always included' : 'New entry')
}

// --- Written by the model -----------------------------------------------------------
// "Write one for me" adds a note and has it written; inside a note, the model writes about
// the title or the keywords typed there. What the user typed is kept (Vivien, 22 December:
// the first scene of a story could be written by the model, and the notes could not).

const settingsStore = useSettingsStore()
const chatStore = useChatStore()
const canWrite = computed(() => Boolean(settingsStore.connection.model) && !chatStore.isBusy && writing.value === null)
const why = computed(() => (settingsStore.connection.model ? `${settingsStore.connection.model} writes it, from the characters and the other notes` : 'Choose a model in Settings first'))

type Written = Pick<LorebookEntry, 'name' | 'keys' | 'content'>
const writing = shallowRef<{ entry: LorebookEntry; id: string } | null>(null)
const written = shallowRef<{ entry: LorebookEntry; before: Written } | null>(null)
watch(writing, (now) => emit('writing', now !== null))

async function writeNew(): Promise<void> {
  if (!canWrite.value) return
  entries.value.push(newLoreEntry())
  openIndex.value = entries.value.length - 1
  // In a long list it would be written out of sight.
  void nextTick(() => root.value?.querySelector('.entry.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  await write(entries.value.at(-1)!, true)
}

/** `isNew`: the note was added to be written, and goes if nothing comes. */
async function write(entry: LorebookEntry, isNew = false): Promise<void> {
  if (!props.subject || !canWrite.value) return
  const { known = [], ...subject } = props.subject()
  const id = crypto.randomUUID()
  const before: Written = { name: entry.name, keys: [...entry.keys], content: entry.content }
  writing.value = { entry, id }
  written.value = null
  problem.value = ''

  let received = ''
  const showIt = (text: string): void => {
    const note = readNote(text)
    if (!before.name.trim()) entry.name = note.title
    if (before.keys.length === 0) entry.keys = note.keys
    entry.content = note.content
  }
  const giveUp = (reason?: string): void => {
    const index = entries.value.indexOf(entry)
    if (isNew && index !== -1) {
      entries.value.splice(index, 1)
      openIndex.value = null
    } else Object.assign(entry, before)
    if (reason) problem.value = reason
  }
  const stopListening = window.api.chat.onEvent((event) => {
    if (event.requestId !== id || event.type !== 'text') return
    received += event.delta
    showIt(received)
  })
  try {
    const outcome = await window.api.worlds.writeNote(
      toPlain({
        requestId: id,
        ...subject,
        about: [before.name.trim(), ...before.keys].filter(Boolean).join(', '),
        known: [...known, ...entries.value.filter((item) => item !== entry && item.enabled).map((item) => item.content)],
      }),
    )
    if (readNote(outcome.text).content) {
      showIt(outcome.text)
      written.value = { entry, before }
    } else giveUp(outcome.status === 'stopped' ? undefined : (outcome.error ?? `${settingsStore.connection.model} did not write a note. Try again.`))
  } catch (error) {
    giveUp(describeError(error))
  } finally {
    stopListening()
    writing.value = null
  }
}

function stop(): void {
  if (writing.value) window.api.chat.cancel(writing.value.id)
}
onBeforeUnmount(() => {
  stop()
  if (writing.value) emit('writing', false)
})

function undo(entry: LorebookEntry): void {
  if (written.value?.entry === entry) Object.assign(entry, written.value.before)
  written.value = null
}

// --- Import a lorebook file ------------------------------------------------------

const fileInput = ref<HTMLInputElement | null>(null)

async function onFilePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // So picking the same file again is noticed.
  if (!file) return

  try {
    const imported = parseLorebookFile(parseJsonBytes(new Uint8Array(await file.arrayBuffer())))
    entries.value.push(...imported)
    problem.value = ''
  } catch (error) {
    problem.value = `${file.name} was not added. ${error instanceof Error ? error.message : String(error)}`
  }
}
</script>

<template>
  <div ref="root" class="lorebook">
    <p v-if="entries.length === 0" class="empty">{{ empty }}</p>

    <div v-for="(entry, index) in entries" :key="index" class="entry" :class="{ open: openIndex === index }">
      <div class="entry-head">
        <button type="button" class="entry-toggle" :aria-expanded="openIndex === index" @click="toggle(index)">
          <ChevronRight class="chevron" :size="14" :stroke-width="2.2" />
          <span class="entry-title" :class="{ off: !entry.enabled }">{{ summary(entry) }}</span>
          <span v-if="!entry.enabled" class="badge">Off</span>
          <span v-else-if="entry.constant" class="badge">Always</span>
        </button>
        <button
          type="button"
          class="entry-remove"
          :aria-label="`Delete entry ${index + 1}`"
          title="Delete this entry"
          @click="remove(index)"
        >
          <Trash2 :size="14" :stroke-width="2" />
        </button>
      </div>

      <div v-if="openIndex === index" class="entry-body">
        <label>
          <span class="label">Keywords</span>
          <span class="hint">Separated by commas. The note is sent when one of them is mentioned.</span>
          <input
            class="field"
            type="text"
            :value="entry.keys.join(', ')"
            :disabled="entry.constant"
            placeholder="harbor, reef, the old port"
            @change="saveKeys(entry, $event)"
          />
        </label>
        <p v-if="entry.selective && entry.secondaryKeys.length" class="hint">
          Set in another app and kept: it also needs one of “{{ entry.secondaryKeys.join(', ') }}”.
        </p>
        <label>
          <span class="label">Note</span>
          <textarea v-model="entry.content" class="field" rows="4" :readonly="writing?.entry === entry" />
        </label>
        <div v-if="subject" class="write">
          <button v-if="writing?.entry === entry" type="button" class="btn btn-small" @click="stop"><Square :size="10" :stroke-width="2.6" />Stop</button>
          <button v-else type="button" class="btn btn-small" :disabled="!canWrite" :title="why" @click="write(entry)">
            <Sparkles :size="13" :stroke-width="2" />{{ entry.content.trim() ? 'Write it again' : 'Write it for me' }}
          </button>
          <button v-if="written?.entry === entry" type="button" class="undo" @click="undo(entry)">Undo</button>
          <span v-else-if="!entry.content.trim() && writing?.entry !== entry" class="hint">From the keywords or the title, if you typed some.</span>
        </div>
        <label class="check">
          <input v-model="entry.constant" type="checkbox" />
          Always send this note, whatever the chat is about
        </label>
        <label class="check">
          <input v-model="entry.enabled" type="checkbox" />
          In use
        </label>
        <label>
          <span class="label">Title <span class="optional">· optional, only shown in this list</span></span>
          <input v-model="entry.name" class="field" type="text" />
        </label>
        <button v-if="pass" type="button" class="btn btn-small pass" @click="passOn(index)">
          <component :is="pass === 'share' ? Globe : Lock" :size="13" :stroke-width="2" />{{ passLabel }}
        </button>
      </div>
    </div>

    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <div class="actions">
      <button type="button" class="btn btn-small" @click="add"><Plus :size="14" :stroke-width="2" />Add a note</button>
      <button v-if="subject" type="button" class="btn btn-small" :disabled="!canWrite" :title="why" @click="writeNew">
        <Sparkles :size="13" :stroke-width="2" />Write one for me
      </button>
      <button type="button" class="btn btn-small" @click="fileInput?.click()">
        <Upload :size="14" :stroke-width="2" />Import a lorebook file
      </button>
      <input
        ref="fileInput"
        class="sr-only"
        type="file"
        accept=".json"
        tabindex="-1"
        aria-hidden="true"
        @change="onFilePicked"
      />
    </div>
  </div>
</template>

<style scoped>
.lorebook {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-faint);
}
.write {
  display: flex;
  align-items: center;
  gap: 10px;
}
.undo {
  padding: 0;
  background: none;
  border: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-text);
}
.pass {
  align-self: flex-start;
}
.empty {
  padding: 18px;
  background: var(--bg-sunken);
  border: 1px dashed var(--border-input);
  border-radius: var(--radius-md);
  color: var(--text-faint);
  text-align: center;
}

.entry {
  background: var(--bg-sunken);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-md);
}
.entry.open {
  border-color: var(--border-hover);
}

.entry-head {
  display: flex;
  align-items: center;
}
.entry-toggle {
  flex: 1;
  min-width: 0;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  background: transparent;
  border: none;
  text-align: left;
}
.chevron {
  flex-shrink: 0;
  color: var(--text-faint);
  transition: transform 0.12s;
}
.open .chevron {
  transform: rotate(90deg);
}
.entry-title {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-title.off {
  color: var(--text-ghost);
}
.badge {
  flex-shrink: 0;
  padding: 1px 7px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-muted);
}
.entry-remove {
  width: 30px;
  height: 28px;
  margin-right: 4px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}
.entry-remove:hover {
  background: var(--bg-button);
  color: var(--danger-text);
}

.entry-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 12px 14px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.label {
  font-size: 12.5px;
  font-weight: 600;
}
.optional {
  font-weight: 400;
  color: var(--text-faint);
}
.entry-body .field {
  background: var(--bg-panel);
}
.check {
  flex-direction: row;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.check input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.problem {
  font-size: 12.5px;
  color: var(--danger-text);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
