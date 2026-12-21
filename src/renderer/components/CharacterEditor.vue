<script setup lang="ts">
import { Camera, Plus, Trash2 } from '@lucide/vue'
// Named apart from the <CardChange> component, which the auto-imports would otherwise not bring in.
import type { CardChange as ModelChange } from '@core/cards/changeCard'
import { OTHER_GREETINGS, type CardSection, type WrittenCard } from '@core/cards/writeCard'
import { EMPTY_CHARACTER } from '@shared/defaults'
import type { ChangedCard, Character, CharacterDraft, LorebookEntry, ReviewedCard } from '@shared/types'

// The page where a character is written or changed, opened with useCharacterEditor().
// Since the December 2026 redesign it fills the window beside the character list, in place
// of a small window where the buttons were out of sight under long fields: the buttons stay
// at the top, who the character is comes first, and each long text gets one big box at a
// time, picked from a short list (the "Création de personnage" mockups). The model's help
// sits in a column on the right.
// Four tabs: who the character is, how chats open, instructions for the model, and its lorebook.
// It works on a copy: the card file is only written when Save is pressed.
// For a new character, the model can write the fields from an idea (<CharacterAssistant />).
// For one that exists, the editor says what would make it better (<CardAdvice />).

const router = useRouter()
const route = useRoute()
/** On the chat screen the character list stays in sight beside the editor; elsewhere the editor takes the whole width. */
const besideList = computed(() => route.path === '/')
const charactersStore = useCharactersStore()
const settingsStore = useSettingsStore()
const { editing, close } = useCharacterEditor()
const { confirm } = useConfirm()

const dialog = ref<HTMLDialogElement | null>(null)

type Tab = 'description' | 'greetings' | 'prompt' | 'lorebook'
const tab = ref<Tab>('description')
const tabs = computed<{ value: Tab; label: string }[]>(() => [
  { value: 'description', label: 'Description' },
  { value: 'greetings', label: 'Greetings' },
  { value: 'prompt', label: 'System prompt' },
  { value: 'lorebook', label: lore.value.length ? `Lorebook · ${lore.value.length}` : 'Lorebook' },
])

/** The long texts of the Description tab, one shown at a time. */
type TextField = 'description' | 'personality' | 'scenario' | 'examples'
const field = ref<TextField>('description')
const TEXTS: Record<TextField, { key: 'description' | 'personality' | 'scenario' | 'exampleMessages'; section: CardSection; label: string; optional: boolean; hint: string; placeholder?: string }> = {
  description: {
    key: 'description',
    section: 'DESCRIPTION',
    label: 'Description',
    optional: false,
    hint: 'Who the character is: looks, past, way of speaking. The model reads this first.',
  },
  personality: {
    key: 'personality',
    section: 'PERSONALITY',
    label: 'Personality',
    optional: true,
    hint: 'Each trait with something the character does that shows it: the model plays a trait from what it sees done.',
    placeholder:
      'Loyal: when someone doubts you, she stands up for you, her voice shaking but firm.\nLikes: rain, old maps. Dislikes: lies. Wants: to find her brother.',
  },
  scenario: { key: 'scenario', section: 'SCENARIO', label: 'Scenario', optional: true, hint: 'Where and when the chat takes place.' },
  examples: {
    key: 'exampleMessages',
    section: 'EXAMPLE DIALOGUE',
    label: 'Example dialogue',
    optional: true,
    hint: 'A few lines showing how the character talks. Start each example with <START>, and write lines as {{user}}: … and {{char}}: …',
  },
}
const textFields = Object.keys(TEXTS) as TextField[]

/** The greeting shown in the Greetings tab: -1 for the first message, else its place among the others. */
const greetingIndex = ref(-1)
const greetingText = computed({
  get: () => (greetingIndex.value < 0 ? draft.value.firstMessage : (draft.value.alternateGreetings[greetingIndex.value] ?? '')),
  set: (text: string) => {
    if (greetingIndex.value < 0) draft.value.firstMessage = text
    else draft.value.alternateGreetings[greetingIndex.value] = text
  },
})

/** The instructions shown in the System prompt tab. */
const promptField = ref<'instructions' | 'reminder'>('instructions')

/** "12 words", or "Empty": what the lists beside the big boxes say of each text. */
function wordsIn(text: string): string {
  const count = text.trim() ? text.trim().split(/\s+/).length : 0
  return count === 0 ? 'Empty' : `${count} ${count === 1 ? 'word' : 'words'}`
}
/** A greeting's first words, to tell it from the others in the list. */
function opening(text: string): string {
  return text.replace(/[*_"“”]/g, '').trim().slice(0, 60) || 'Empty'
}

/**
 * Brings the part of the card a section of the model's writing belongs to on screen: its tab,
 * and in that tab, its box. `LAST GREETING` is the last of the other greetings.
 */
function show(section: string | null): void {
  if (section === 'LORE') tab.value = 'lorebook'
  else if (section === 'FIRST MESSAGE') {
    tab.value = 'greetings'
    greetingIndex.value = -1
  } else if (section === 'LAST GREETING' || section === 'GREETING') {
    tab.value = 'greetings'
    greetingIndex.value = draft.value.alternateGreetings.length - 1
  } else if ((OTHER_GREETINGS as readonly string[]).includes(section ?? '')) {
    tab.value = 'greetings'
    greetingIndex.value = Math.min((OTHER_GREETINGS as readonly string[]).indexOf(section!), draft.value.alternateGreetings.length - 1)
  } else {
    const text = textFields.find((name) => TEXTS[name].section === section)
    if (text) {
      tab.value = 'description'
      field.value = text
    }
  }
}

/** Said under the boxes: braces written out here, where Vue does not read them. */
const macrosHint = '{{char}} and {{user}} are replaced by the two names.'
const instructionsHint =
  "Used for this character in place of the app's system prompt. Write {{original}} where the app's own prompt should be kept. Leave empty to use the app's."

/** The character being changed, or null for a new one. */
const original = ref<Character | null>(null)

/** A partner's card (see useAuthors): its author is credited as they asked, and cannot be changed here. */
const { partnerOf } = useAuthors()
const partner = computed(() => partnerOf(original.value?.creator?.name))
const draft = ref<CharacterDraft>(toPlain(EMPTY_CHARACTER))
/** Tags are typed as one line, separated by commas. */
const tagsText = ref('')
/** The lorebook entries. They are only written to the card if they were changed here. */
const lore = ref<LorebookEntry[]>([])
let untouchedLore = ''
/** A picture picked in this window, not saved yet. */
const picture = ref<{ bytes: Uint8Array; url: string } | null>(null)
const saving = ref(false)
const problem = ref('')

let untouched = ''
const snapshot = (): string => JSON.stringify([draft.value, tagsText.value, lore.value])
const isDirty = (): boolean => picture.value !== null || snapshot() !== untouched

// flush: 'post' = run once the form is rendered, so the dialog can focus its first field.
watch(
  editing,
  (request) => {
    if (!request) {
      dialog.value?.close()
      return
    }

    original.value = request.character
    draft.value = toPlain(pickDraft(request.character ?? EMPTY_CHARACTER))
    draft.value.creatorName = request.character?.creator?.name ?? ''
    tagsText.value = draft.value.tags.join(', ')
    lore.value = toPlain(request.character?.lorebook?.entries ?? [])
    untouchedLore = JSON.stringify(lore.value)
    tab.value = 'description'
    field.value = 'description'
    greetingIndex.value = -1
    promptField.value = 'instructions'
    problem.value = ''
    releasePicture()
    untouched = snapshot()
    assistBusy.value = false
    beforeFix = null
    emptyText = writtenFields()
    lastWritten = ''
    writingSection = null
    dialog.value?.showModal()
  },
  { flush: 'post' },
)

/** Only the fields the editor shows. The rest of a Character (id, lorebook…) is not its to send back. */
function pickDraft(source: CharacterDraft): CharacterDraft {
  const fields = Object.keys(EMPTY_CHARACTER) as (keyof CharacterDraft)[]
  return Object.fromEntries(fields.map((key) => [key, source[key]])) as unknown as CharacterDraft
}

const pictureUrl = computed(() => picture.value?.url ?? original.value?.portraitUrl)

// --- Written by the model, from an idea -------------------------------------------

const assistant = ref<{ stop(): void } | null>(null)
/** The model is writing: the fields fill in by themselves and are not to be typed in. */
const assistBusy = ref(false)

/** The fields the model writes. The picture and the system prompt are not among them. */
const writtenFields = (): string =>
  JSON.stringify([
    draft.value.name,
    draft.value.tagline,
    draft.value.description,
    draft.value.personality,
    draft.value.scenario,
    draft.value.exampleMessages,
    draft.value.firstMessage,
    draft.value.alternateGreetings,
    tagsText.value,
    lore.value,
  ])
let emptyText = ''
/** Those fields as the model last left them: writing again over them loses nothing of the user's. */
let lastWritten = ''

async function mayReplace(): Promise<boolean> {
  const now = writtenFields()
  if (now === emptyText || now === lastWritten) return true
  return confirm({
    title: 'Write over what is there?',
    message:
      'The name, the description, the greetings, the tags and the lorebook are written again from your idea. The picture and the system prompt are kept.',
    confirmLabel: 'Write again',
  })
}

let writingSection: CardSection | null = null

/** Shows what the model has written so far, and follows the field it is writing in. */
function onWritten(card: WrittenCard, finished: boolean): void {
  draft.value.name = card.name ?? ''
  draft.value.tagline = card.tagline ?? ''
  draft.value.description = card.description ?? ''
  draft.value.personality = card.personality ?? ''
  draft.value.scenario = card.scenario ?? ''
  draft.value.exampleMessages = card.exampleMessages ?? ''
  draft.value.firstMessage = card.firstMessage ?? ''
  draft.value.alternateGreetings = [...(card.otherGreetings ?? [])]
  lore.value = (card.lore ?? []).map((note) => ({ ...newLoreEntry(), keys: [...note.keys], content: note.content }))
  tagsText.value = (card.tags ?? []).join(', ')
  problem.value = ''

  if (finished) {
    // Back to the top, to read it through from the name down.
    lastWritten = writtenFields()
    writingSection = null
    tab.value = 'description'
    field.value = 'description'
    greetingIndex.value = -1
    void nextTick(() => {
      markWriting(null)
      dialog.value?.querySelector('.main')?.scrollTo({ top: 0 })
    })
    return
  }

  if (card.last !== writingSection) {
    writingSection = card.last
    show(card.last)
  }
  void nextTick(() => {
    const box = dialog.value?.querySelector<HTMLElement>(`[data-section="${writingSection}"]`)
    markWriting(box ?? null)
    box?.scrollIntoView({ block: 'nearest' })
    if (box instanceof HTMLTextAreaElement) box.scrollTop = box.scrollHeight
  })
}

// Whatever way the writing ends, no field stays lit.
watch(assistBusy, (busy) => {
  if (!busy) void nextTick(() => markWriting(null))
})

/**
 * Lights up the field the model is writing in, and no other. A plain attribute, set by
 * hand: the fields come and go with the tabs, and Vue leaves alone what it did not put there.
 */
function markWriting(field: HTMLElement | null): void {
  for (const lit of dialog.value?.querySelectorAll('[data-writing]') ?? []) if (lit !== field) lit.removeAttribute('data-writing')
  field?.setAttribute('data-writing', '')
}

// --- Advice on a character that exists, and its fixes --------------------------------

/** The card as it is in the editor, for the advice to look at. */
const reviewed = computed<ReviewedCard>(() => {
  const notes = lore.value.filter((entry) => entry.enabled && entry.content.trim())
  return {
    name: draft.value.name,
    tagline: draft.value.tagline,
    description: draft.value.description,
    personality: draft.value.personality,
    scenario: draft.value.scenario,
    exampleMessages: draft.value.exampleMessages,
    firstMessage: draft.value.firstMessage,
    alternateGreetings: draft.value.alternateGreetings,
    loreCount: notes.length,
    loreKeys: notes.flatMap((entry) => entry.keys),
  }
})

/** What the fields held before the last fix or change, to put back if the user does not like it. */
let beforeFix: { draft: CharacterDraft; lore: LorebookEntry[]; tags?: string } | null = null

/** Shows what the model has written so far for a fix, in the field it belongs to. */
function onImproved(card: WrittenCard, finished: boolean, sections: CardSection[]): void {
  if (card.last === null && !finished) {
    beforeFix = { draft: toPlain(draft.value), lore: toPlain(lore.value) } // A fix begins.
    problem.value = ''
    return
  }
  const before = beforeFix
  if (!before) return

  for (const section of sections) {
    if (section === 'DESCRIPTION' && card.description) draft.value.description = card.description
    if (section === 'EXAMPLE DIALOGUE' && card.exampleMessages) draft.value.exampleMessages = card.exampleMessages
    if (section === 'FIRST MESSAGE' && card.firstMessage) draft.value.firstMessage = card.firstMessage
    if (section === 'SECOND GREETING' && card.otherGreetings?.[0]) {
      // Added after the greetings that were there; an empty box left by the user is not kept.
      draft.value.alternateGreetings = [...before.draft.alternateGreetings.filter((text) => text.trim()), card.otherGreetings[0]]
    }
    if (section === 'LORE' && card.lore?.length) {
      lore.value = [...toPlain(before.lore), ...card.lore.map((note) => ({ ...newLoreEntry(), keys: [...note.keys], content: note.content }))]
    }
  }

  // Follow the writing: its tab and its box, brought into view.
  const section = sections[0]
  show(section === 'SECOND GREETING' ? 'LAST GREETING' : (section ?? null))
  void nextTick(() => {
    const box = section === 'SECOND GREETING' ? dialog.value?.querySelector<HTMLElement>('.big') : dialog.value?.querySelector<HTMLElement>(`[data-section="${section}"]`)
    box?.scrollIntoView({ block: 'nearest' })
    if (box instanceof HTMLTextAreaElement && !finished) box.scrollTop = box.scrollHeight
  })
}

function undoFix(): void {
  if (!beforeFix) return
  draft.value = beforeFix.draft
  lore.value = beforeFix.lore
  if (beforeFix.tags !== undefined) tagsText.value = beforeFix.tags
  beforeFix = null
}

// --- "Change it": the parts a change asked in words touches -------------------------

const changer = ref<{ stop(): void } | null>(null)

/** The card as the model reads it for a change: every field it may rewrite, and every lorebook note. */
const changeable = computed<ChangedCard>(() => ({
  name: draft.value.name,
  tagline: draft.value.tagline,
  description: draft.value.description,
  personality: draft.value.personality,
  scenario: draft.value.scenario,
  exampleMessages: draft.value.exampleMessages,
  tags: tagsText.value.split(',').map((tag) => tag.trim()).filter(Boolean),
  firstMessage: draft.value.firstMessage,
  alternateGreetings: draft.value.alternateGreetings,
  lore: lore.value.map((entry) => ({ keys: entry.keys, content: entry.content })),
}))

/**
 * Shows what the model has rewritten so far. Every time from the card as it was before
 * the change, so a part that is being written replaces the old one and nothing else moves.
 */
function onChanged(change: ModelChange, finished: boolean): void {
  if (change.last === null && !finished) {
    beforeFix = { draft: toPlain(draft.value), lore: toPlain(lore.value), tags: tagsText.value } // A change begins.
    problem.value = ''
    return
  }
  const before = beforeFix
  if (!before) return

  const next = toPlain(before.draft)
  const { fields } = change
  if (fields.NAME !== undefined) next.name = fields.NAME
  if (fields.TAGLINE !== undefined) next.tagline = fields.TAGLINE
  if (fields.DESCRIPTION !== undefined) next.description = fields.DESCRIPTION
  if (fields.PERSONALITY !== undefined) next.personality = fields.PERSONALITY
  if (fields.SCENARIO !== undefined) next.scenario = fields.SCENARIO
  if (fields['EXAMPLE DIALOGUE'] !== undefined) next.exampleMessages = fields['EXAMPLE DIALOGUE']
  if (fields['FIRST MESSAGE'] !== undefined) next.firstMessage = fields['FIRST MESSAGE']
  // Other openings by their place; one past the end is a new one.
  for (const [index, text] of [...change.greetings].sort(([a], [b]) => a - b)) {
    if (index < next.alternateGreetings.length) next.alternateGreetings[index] = text
    else next.alternateGreetings.push(text)
  }
  draft.value = next
  tagsText.value = fields.TAGS !== undefined ? fields.TAGS.split(',').map((tag) => tag.trim()).filter(Boolean).join(', ') : (before.tags ?? tagsText.value)

  // Lorebook notes by their place: rewritten in place (their settings kept), added, or removed.
  const notes = toPlain(before.lore)
  const removed = new Set<number>()
  for (const item of change.lore) {
    if (item.index === null) notes.push({ ...newLoreEntry(), keys: [...item.keys], content: item.content })
    else if (item.index >= 0 && item.index < before.lore.length) {
      if (item.remove) removed.add(item.index)
      else notes[item.index] = { ...notes[item.index]!, keys: [...item.keys], content: item.content }
    }
  }
  lore.value = notes.filter((_, index) => !removed.has(index))

  if (finished) return
  // Follow the writing: its tab and its box, brought into view.
  const last = change.last
  show(last)
  void nextTick(() => {
    const box = last === 'GREETING' ? dialog.value?.querySelector<HTMLElement>('.big') : dialog.value?.querySelector<HTMLElement>(`[data-section="${last}"]`)
    box?.scrollIntoView({ block: 'nearest' })
  })
}

// --- Picture ---------------------------------------------------------------------

const fileInput = ref<HTMLInputElement | null>(null)

async function onPicturePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // So picking the same file again is noticed.
  if (!file) return

  try {
    const picked = await pictureToPng(file)
    releasePicture()
    picture.value = picked
    problem.value = ''
  } catch (error) {
    problem.value = error instanceof Error ? error.message : String(error)
  }
}

function releasePicture(): void {
  if (picture.value) URL.revokeObjectURL(picture.value.url)
  picture.value = null
}

// --- Greetings -------------------------------------------------------------------

async function addGreeting(): Promise<void> {
  draft.value.alternateGreetings.push('')
  greetingIndex.value = draft.value.alternateGreetings.length - 1
  await nextTick()
  dialog.value?.querySelector<HTMLTextAreaElement>('.big')?.focus()
}

function removeGreeting(index: number): void {
  draft.value.alternateGreetings.splice(index, 1)
  greetingIndex.value = Math.min(index, draft.value.alternateGreetings.length - 1)
}

// --- Save and close --------------------------------------------------------------

/** `asNew`: "Save as new character", a copy with these changes; the original stays as it was. */
async function save(asNew = false): Promise<void> {
  if (saving.value || assistBusy.value) return
  if (!draft.value.name.trim()) {
    problem.value = 'Give the character a name.'
    void nextTick(() => dialog.value?.querySelector<HTMLInputElement>('.name')?.focus())
    return
  }

  saving.value = true
  problem.value = ''
  const tags = tagsText.value.split(',').map((tag) => tag.trim())
  const toSave: CharacterDraft = { ...draft.value, tags: tags.filter(Boolean) }
  // A partner's card keeps its creator as it is (see `partner`).
  if (partner.value) delete toSave.creatorName
  // An untouched lorebook is not sent at all, so the card's own stays exactly as it is.
  if (JSON.stringify(lore.value) !== untouchedLore) {
    toSave.lorebookEntries = lore.value.filter((entry) => entry.content.trim() || entry.keys.length || entry.source !== null)
  }

  try {
    if (original.value && asNew) {
      // Under the same name, the copy becomes "Mara 2" (or 3…): the two are told apart in every list.
      toSave.name = freeName(toSave.name.trim())
      // The copy opens straight into its first chat, like a new character.
      const copied = await charactersStore.copy(original.value.id, toSave, picture.value?.bytes)
      charactersStore.select(copied.id)
      void router.push('/')
    } else if (original.value) {
      await charactersStore.update(original.value.id, toSave, picture.value?.bytes)
    } else {
      // A new character opens straight into its first chat.
      const created = await charactersStore.create(toSave, picture.value?.bytes)
      charactersStore.select(created.id)
      void router.push('/')
    }
    finish()
  } catch (error) {
    problem.value = `The character could not be saved. ${describeError(error)}`
  } finally {
    saving.value = false
  }
}

/** `name`, or "name 2", "name 3"… when a character already has it. */
function freeName(name: string): string {
  const taken = new Set(charactersStore.characters.map((character) => character.name.trim().toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name
  const base = name.replace(/\s+\d+$/, '')
  let number = 2
  while (taken.has(`${base} ${number}`.toLowerCase())) number += 1
  return `${base} ${number}`
}

/** Errors from the main process arrive wrapped: "Error invoking remote method '…': Error: <the message>". */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

async function cancel(): Promise<void> {
  if (saving.value) return
  assistant.value?.stop() // Closing the window also ends what the model is writing.
  changer.value?.stop()
  if (isDirty()) {
    const discard = await confirm({
      title: 'Discard your changes?',
      message: original.value
        ? `What you changed about ${original.value.name} has not been saved.`
        : 'This character has not been saved.',
      confirmLabel: 'Discard changes',
    })
    if (!discard) return
  }
  finish()
}

function finish(): void {
  releasePicture()
  close()
}
</script>

<template>
  <!-- @cancel is the Escape key: it goes through the same question as the Cancel button -->
  <dialog ref="dialog" class="editor" :class="{ 'beside-list': besideList }" aria-labelledby="editor-title" @cancel.prevent="cancel">
    <!-- No submit button on purpose: pressing Enter in a field must not save and close the page -->
    <form v-if="editing" class="page" novalidate @submit.prevent>
      <!-- The buttons stay here, at the top, however long the texts below are -->
      <header class="top">
        <div class="top-text">
          <h2 id="editor-title" class="title-serif">{{ original ? `Edit ${original.name}` : 'New character' }}</h2>
          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
          <p v-else class="top-hint">
            Nothing is saved until you {{ original ? 'save' : 'create the character' }}.
          </p>
        </div>
        <button type="button" class="btn" :disabled="saving" @click="cancel">Cancel</button>
        <button
          v-if="original"
          type="button"
          class="btn"
          :disabled="saving || assistBusy"
          :title="`Keep ${original.name} as they are, and save this as another character`"
          @click="save(true)"
        >
          Save as new character
        </button>
        <button type="button" class="btn btn-primary" :disabled="saving || assistBusy" @click="save()">
          {{ original ? 'Save' : 'Create character' }}
        </button>
      </header>

      <div class="body">
        <div class="main">
          <!-- Who the character is: always in view, above the tabs -->
          <section class="identity-row" aria-label="Who the character is">
            <button type="button" class="picture" aria-label="Choose a picture" title="Choose a picture" @click="fileInput?.click()">
              <img v-if="pictureUrl" :src="pictureUrl" alt="" draggable="false" />
              <CharacterAvatar v-else :name="draft.name || '?'" :size="128" />
              <span class="picture-badge"><Camera :size="14" :stroke-width="2" />Picture</span>
            </button>
            <input
              ref="fileInput"
              class="sr-only"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
              tabindex="-1"
              aria-hidden="true"
              @change="onPicturePicked"
            />

            <div class="identity" :inert="assistBusy">
              <label>
                <span class="label">Name</span>
                <input
                  v-model="draft.name"
                  data-section="NAME"
                  class="field name"
                  type="text"
                  maxlength="80"
                  placeholder="Character name"
                  autofocus
                />
              </label>
              <label>
                <span class="label">Tagline <span class="optional">· shown under the name</span></span>
                <input v-model="draft.tagline" data-section="TAGLINE" class="field" type="text" maxlength="90" placeholder="One line, optional" />
              </label>
              <label>
                <span class="label">Tags <span class="optional">· separated by commas</span></span>
                <input v-model="tagsText" class="field" type="text" placeholder="Mystery, Slow burn, Coastal" data-section="TAGS" />
              </label>
              <label>
                <span class="label">Author <span class="optional">· optional</span></span>
                <input
                  v-if="partner"
                  :value="partner.name"
                  class="field"
                  type="text"
                  disabled
                  :title="`Written by ${partner.name}, who shares this character with the app. Their credit stays on the card.`"
                />
                <input
                  v-else
                  v-model="draft.creatorName"
                  class="field"
                  type="text"
                  maxlength="80"
                  placeholder="Your name or pseudonym"
                  title="Shown as “by …” here and in other apps if you share the card"
                />
              </label>
            </div>
          </section>

          <SegmentedControl v-model="tab" :options="tabs" label="Sections" />

          <div class="fields" :inert="assistBusy">
            <!-- Description: a short list, and the chosen text in one big box -->
            <div v-if="tab === 'description'" class="split">
              <nav class="list" aria-label="Description texts">
                <button
                  v-for="name in textFields"
                  :key="name"
                  type="button"
                  class="item"
                  :class="{ on: field === name }"
                  :aria-current="field === name"
                  @click="field = name"
                >
                  <span class="item-label">{{ TEXTS[name].label }}</span>
                  <span class="item-meta">{{ wordsIn(draft[TEXTS[name].key]) }}{{ TEXTS[name].optional ? ' · optional' : '' }}</span>
                </button>
              </nav>
              <div class="pane">
                <div class="pane-head">
                  <label :for="`text-${field}`" class="pane-title">{{ TEXTS[field].label }}</label>
                  <span class="pane-hint">{{ TEXTS[field].hint }}</span>
                </div>
                <textarea
                  :id="`text-${field}`"
                  :key="field"
                  v-model="draft[TEXTS[field].key]"
                  class="field big"
                  :class="{ mono: field === 'examples' }"
                  :data-section="TEXTS[field].section"
                  :placeholder="TEXTS[field].placeholder"
                  :spellcheck="field !== 'examples'"
                />
                <p class="pane-foot">
                  <span>{{ macrosHint }}</span>
                  <span>{{ wordsIn(draft[TEXTS[field].key]) }}</span>
                </p>
              </div>
            </div>

            <!-- Greetings: the first message and the others, one at a time -->
            <div v-else-if="tab === 'greetings'" class="split">
              <nav class="list" aria-label="Greetings">
                <button
                  type="button"
                  class="item"
                  :class="{ on: greetingIndex < 0 }"
                  :aria-current="greetingIndex < 0"
                  @click="greetingIndex = -1"
                >
                  <span class="item-label">First message</span>
                  <span class="item-meta">{{ opening(draft.firstMessage) }}</span>
                </button>
                <button
                  v-for="(text, index) in draft.alternateGreetings"
                  :key="index"
                  type="button"
                  class="item"
                  :class="{ on: greetingIndex === index }"
                  :aria-current="greetingIndex === index"
                  @click="greetingIndex = index"
                >
                  <span class="item-label">Greeting {{ index + 2 }}</span>
                  <span class="item-meta">{{ opening(text) }}</span>
                </button>
                <button type="button" class="add" @click="addGreeting">
                  <Plus :size="14" :stroke-width="2" />Add a greeting
                </button>
                <p class="list-hint">A new chat opens with the first message. The others are its other versions: the arrows under it switch between them.</p>
              </nav>
              <div class="pane">
                <div class="pane-head">
                  <label for="greeting-text" class="pane-title">{{ greetingIndex < 0 ? 'First message' : `Greeting ${greetingIndex + 2}` }}</label>
                  <span class="pane-hint">
                    {{
                      greetingIndex < 0
                        ? 'What the character says to open every new chat. It sets the tone and the length of the replies.'
                        : `Version ${greetingIndex + 2} of the first message, for another way to begin.`
                    }}
                  </span>
                  <button
                    v-if="greetingIndex >= 0"
                    type="button"
                    class="remove"
                    :aria-label="`Remove greeting ${greetingIndex + 2}`"
                    title="Remove this greeting"
                    @click="removeGreeting(greetingIndex)"
                  >
                    <Trash2 :size="14" :stroke-width="2" />
                  </button>
                </div>
                <textarea
                  id="greeting-text"
                  :key="`greeting-${greetingIndex}`"
                  v-model="greetingText"
                  class="field big"
                  :data-section="greetingIndex < 0 ? 'FIRST MESSAGE' : OTHER_GREETINGS[greetingIndex]"
                />
                <p class="pane-foot">
                  <span>Use *asterisks* for actions. {{ macrosHint }}</span>
                  <span>{{ wordsIn(greetingText) }}</span>
                </p>
              </div>
            </div>

            <LorebookEditor v-else-if="tab === 'lorebook'" v-model="lore" data-section="LORE" />

            <!-- Instructions for the model: rarely needed, so said plainly -->
            <div v-else class="split">
              <nav class="list" aria-label="Instructions">
                <button
                  type="button"
                  class="item"
                  :class="{ on: promptField === 'instructions' }"
                  :aria-current="promptField === 'instructions'"
                  @click="promptField = 'instructions'"
                >
                  <span class="item-label">Instructions</span>
                  <span class="item-meta">{{ draft.systemPrompt.trim() ? wordsIn(draft.systemPrompt) : 'The app’s own' }}</span>
                </button>
                <button
                  type="button"
                  class="item"
                  :class="{ on: promptField === 'reminder' }"
                  :aria-current="promptField === 'reminder'"
                  @click="promptField = 'reminder'"
                >
                  <span class="item-label">Reminder</span>
                  <span class="item-meta">{{ draft.postHistoryInstructions.trim() ? wordsIn(draft.postHistoryInstructions) : 'None' }}</span>
                </button>
                <p class="list-hint">Optional. Most characters play well without them.</p>
              </nav>
              <div class="pane">
                <template v-if="promptField === 'instructions'">
                  <div class="pane-head">
                    <label for="prompt-text" class="pane-title">Instructions for the model</label>
                    <span class="pane-hint">{{ instructionsHint }}</span>
                  </div>
                  <textarea id="prompt-text" key="instructions" v-model="draft.systemPrompt" class="field big mono" spellcheck="false" />
                </template>
                <template v-else>
                  <div class="pane-head">
                    <label for="prompt-text" class="pane-title">Reminder after the conversation</label>
                    <span class="pane-hint">Repeated at the end of every request, where the model reads it last. Keep it short.</span>
                  </div>
                  <textarea id="prompt-text" key="reminder" v-model="draft.postHistoryInstructions" class="field big mono" spellcheck="false" />
                </template>
                <p v-if="!settingsStore.generation.useCardPrompts" class="note">
                  These are not used right now: “Follow the instructions written into character cards” is turned off in
                  Settings › Generation.
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- The model's help: write the card from an idea, or improve and change one that exists -->
        <aside class="helper" aria-label="Help from the model">
          <!-- `editing`, not `original`: that one is only set once the page opens, a moment too late
               for the focus, which goes to the first field on screen at that instant. -->
          <CharacterAssistant
            v-if="!editing.character"
            ref="assistant"
            v-model:busy="assistBusy"
            :in-story="editing.inStory ?? null"
            :may-replace="mayReplace"
            @written="onWritten"
          />
          <CardAdvice v-else ref="assistant" v-model:busy="assistBusy" :card="reviewed" @written="onImproved" @undo="undoFix" />
          <CardChange v-if="editing.character" ref="changer" v-model:busy="assistBusy" :card="changeable" @changed="onChanged" @undo="undoFix" />
        </aside>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
/* The editor covers the window beside the character list, under the title bar: a page of its
   own. Still a <dialog>, so the keyboard stays in it and Escape asks before closing. */
/* A page, not a window over another page: it fills the window under the title bar with the
   window's own darkest colour, as the chat does; only the model's help floats, on the right.
   On the chat screen the character list stays in sight on its left. */
.editor {
  position: fixed;
  inset: var(--window-bar-height) 0 0 0;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: var(--float-gap);
  background: var(--bg-sidebar);
  border: none;
  color: var(--text);
  overflow: hidden;
}
.editor.beside-list {
  left: calc(var(--sidebar-width) + var(--float-gap));
  padding-left: 0;
}
/* Nothing to dim on other screens (the page covers them); beside the list, a light shade
   says the list cannot be used while the editor is open. */
.editor::backdrop {
  background: transparent;
}
.editor.beside-list::backdrop {
  background: rgb(0 0 0 / 0.25);
}

.page {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.top {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  /* No back arrow: Cancel does that, and asks first if something would be lost. */
  padding: 14px 18px 14px 14px;
}
.top-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.top-text h2 {
  font-size: 26px;
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top-hint {
  font-size: 12.5px;
  color: var(--text-faint);
}
.problem {
  font-size: 12.5px;
  color: var(--danger-text);
}

.body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: var(--float-gap);
}

/* The left part scrolls as a whole only when the window is too short; the big boxes take the room there is. */
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 6px 8px 8px 14px;
  overflow-y: auto;
}
.main > * {
  flex-shrink: 0;
}

.identity-row {
  display: flex;
  gap: 18px;
}
.picture {
  position: relative;
  flex-shrink: 0;
  width: 128px;
  height: 128px;
  padding: 0;
  background: none;
  border: none;
  border-radius: var(--radius-lg);
}
.picture img {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  /* Card pictures are tall portraits: keep the top, where the face usually is. */
  object-fit: cover;
  object-position: top center;
}
.picture :deep(.avatar) {
  border-radius: inherit;
}
.picture-badge {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  background: rgb(0 0 0 / 0.6);
  border-radius: var(--radius-pill);
  font-size: 11.5px;
  font-weight: 600;
  color: #fff;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 0.12s;
}
.picture:hover .picture-badge,
.picture:focus-visible .picture-badge,
.picture:not(:has(img)) .picture-badge {
  opacity: 1;
}

.identity {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
  align-content: start;
}
.identity label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
}
.optional {
  font-weight: 400;
  color: var(--text-faint);
}
.identity .field {
  height: 36px;
}
.name {
  font-family: var(--font-display);
  font-size: 19px;
}

/* --- A short list, and one big box -------------------------------------------- */

.main > .fields {
  /* Takes what the window leaves, at least enough to write in comfortably. A long list
     (eleven greetings, a big lorebook) scrolls inside it instead of pushing the box down. */
  flex: 1 1 0;
  min-height: 420px;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.split {
  flex: 1;
  display: flex;
  gap: 16px;
  min-height: 0;
}
.list {
  width: 200px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow-y: auto;
}
.list > * {
  flex-shrink: 0;
}
.item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  background: transparent;
  border: none;
  border-radius: var(--radius-md);
  text-align: left;
}
.item:hover {
  background: var(--bg-panel);
}
.item.on {
  background: var(--bg-active);
}
.item-label {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}
.item-meta {
  font-size: 11.5px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.add {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  margin-top: 6px;
  padding: 0 12px;
  background: transparent;
  border: 1px dashed var(--border-hover);
  border-radius: var(--radius-pill);
  color: var(--text-soft);
  font-size: 12.5px;
  font-weight: 600;
}
.add:hover {
  border-style: solid;
  color: var(--text);
}
.list-hint {
  margin-top: auto;
  padding: 10px 4px 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-faint);
}

.pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pane-head {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-right: 40px;
}
.pane-title {
  font-family: var(--font-display);
  font-size: 22px;
  line-height: 1.15;
}
.pane-hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-faint);
}
.remove {
  position: absolute;
  top: 0;
  right: 0;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  color: var(--text-muted);
}
.remove:hover {
  color: var(--danger-text);
  border-color: var(--danger-border);
}

/* The big box: a page to read, not a form field. Lines kept short enough to read with ease. */
.big {
  flex: 1;
  min-height: 240px;
  height: auto;
  padding: 18px 24px;
  background: var(--bg-sunken);
  border-radius: var(--radius-lg);
  font-family: var(--font-prose);
  font-size: 18px;
  line-height: 1.7;
  resize: none;
}
.big.mono {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.6;
}
.pane-foot {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  font-size: 11.5px;
  color: var(--text-faint);
}

/* The field the model is writing in: one can see where the words are landing. */
[data-writing] {
  border-color: var(--accent-strong);
  animation: writing-here 1.5s ease-in-out infinite;
}
@keyframes writing-here {
  0%,
  100% {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent-strong) 18%, transparent);
  }
  50% {
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent-strong) 34%, transparent);
  }
}
@media (prefers-reduced-motion: reduce) {
  [data-writing] {
    animation: none;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-strong) 26%, transparent);
  }
}

.note {
  padding: 10px 12px;
  background: var(--bg-sunken);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-md);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-muted);
}

/* --- The model's help, on the right ------------------------------------------- */

.helper {
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 12px 12px 0;
  overflow-y: auto;
}
.helper > * {
  flex-shrink: 0;
}

/* A narrow window: the help goes under the texts instead of beside them. */
@media (max-width: 1180px) {
  .body {
    flex-direction: column;
    overflow-y: auto;
  }
  .main {
    overflow: visible;
  }
  .helper {
    width: auto;
    padding: 0 14px 14px;
    overflow: visible;
  }
}
</style>
