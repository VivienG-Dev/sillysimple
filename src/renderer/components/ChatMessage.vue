<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, CircleHelp, Copy, CornerDownRight, ImagePlus, LoaderCircle, Pencil, RefreshCw, Trash2, Volume2, WandSparkles, X } from '@lucide/vue'
import { motion } from 'motion-v'
import type { ChatMessage, ChatRole, ReplyProblem, Rewrite, RewriteKind, SceneDirection } from '@shared/types'
import { lineAt, WAITING_STEP } from '@core/mood/waiting'

// One message. Used both for saved messages and for the reply being written (`streaming`).
// It only shows things and reports what the user asks for; the page decides what happens.

const props = defineProps<{
  role: ChatRole
  author: string
  /** Address of the character's picture, if their card has one. */
  portrait?: string
  content: string
  streaming?: boolean
  /** The model is reasoning before it writes. */
  thinking?: boolean
  /** Old messages are being summed up before the reply is written. */
  remembering?: boolean
  /** What to say while the reply has not started: "Lyra hesitates…", then plainer lines. */
  waiting?: readonly string[]
  /** The stage direction this reply was written under ("Something happens", …). */
  direction?: SceneDirection
  /** This character's messages set neither speech nor actions apart (see messageParts). */
  plainTalker?: boolean
  /** In a chat with several characters: the colour of this one, on the name and what they say. */
  speakerColor?: string
  /** e.g. "llama3.1:8b · 3.1 s" */
  caption?: string
  /** The versions of this reply, when it has several. */
  swipes?: ChatMessage['swipes']
  /** The versions of this message can be browsed (the last reply, or the greeting of a new chat). */
  canSwipe?: boolean
  /** Another version can be written by the model. Not for greetings: those come from the card. */
  canRegenerate?: boolean
  /** The reply was cut short by the length limit and the model can write the rest of it. */
  canContinue?: boolean
  canDelete?: boolean
  /** What the chat already keeps to, after "Something's off": shown there, to be taken back. */
  problems?: readonly ReplyProblem[]
  /** This reply was just put right: what was wrong with it. */
  fixed?: ReplyProblem
  /** A reply is being generated: nothing can be changed meanwhile. */
  busy?: boolean
  /**
   * This message can be read aloud, and where that stands: not asked for, the sound is
   * on its way, or it is being heard. Left out: no speaker button (no voice is set up).
   */
  voice?: 'idle' | 'loading' | 'playing'
  /** A picture can be drawn of this message (Settings › Pictures). */
  canDraw?: boolean
  /** Why this message could not be read aloud, when it was asked for. */
  voiceProblem?: string
}>()

const emit = defineEmits<{
  /** Write another version of this reply. */
  regenerate: []
  /** Write this reply again, changed the way the user asks. */
  rewrite: [how: Rewrite]
  /** The chat no longer has to keep to this. */
  dropProblem: [problem: ReplyProblem]
  /** Write the rest of this reply, which was cut short. */
  continue: []
  /** Show the version at this index. */
  swipe: [index: number]
  edit: [content: string]
  delete: []
  /** Read this message aloud, or stop reading it. */
  speak: []
  /** Prepare a picture of this message. */
  draw: []
}>()

/** Under the message: its pictures (see MessagePictures). */
defineSlots<{ pictures?: () => unknown }>()

const settingsStore = useSettingsStore()
const written = computed(() => (props.streaming ? closeOpenAction(props.content) : props.content))
const html = computed(() =>
  formatMessage(written.value, { media: settingsStore.appearance.webMedia, styled: settingsStore.appearance.styledText }),
)

// --- Bubbles ---------------------------------------------------------------------
// Settings › Appearance › Chat layout. The same message, cut into what is said (a bubble
// each) and what is told (outside). See src/renderer/utils/bubbles.ts.

const bubbles = computed(() => settingsStore.appearance.chatLayout === 'bubbles')
const parts = computed(() =>
  bubbles.value
    ? messageParts(written.value, { media: settingsStore.appearance.webMedia, streaming: props.streaming, plainTalker: props.plainTalker || props.role === 'user' })
    : [],
)
const upright = computed(() => isMostlyTold(parts.value))

/**
 * A picture or a sound from the web that could not be had (the site refuses it, or it is
 * gone): a short note in its place, rather than an empty space or a player stuck at 0:00.
 * Error events do not bubble, so this listens while they go down (capture).
 */
function onMediaError(event: Event): void {
  const element = event.target
  if (!(element instanceof HTMLImageElement || element instanceof HTMLMediaElement)) return
  if (!element.classList.contains('media-picture') && !element.classList.contains('media-sound') && !element.classList.contains('media-video')) return
  const note = document.createElement('span')
  note.className = 'media-missing'
  note.textContent = element instanceof HTMLImageElement ? 'Picture unavailable' : 'Sound unavailable'
  element.replaceWith(note)
}
const directed = computed(() => directionChoice(props.direction))

// --- Before the first word ---------------------------------------------------------
// One line at a time, the next one every few seconds, for as long as the model is silent.

const waitStep = ref(0)
let waitTimer: ReturnType<typeof setInterval> | undefined
const waitingNow = computed(() => !!props.streaming && !props.content && !props.thinking && !props.remembering)
watch(
  waitingNow,
  (now) => {
    clearInterval(waitTimer)
    waitStep.value = 0
    if (now) waitTimer = setInterval(() => waitStep.value++, WAITING_STEP)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(waitTimer))

const waitLabel = computed(() => {
  if (props.remembering) return 'Remembering earlier messages…'
  if (props.thinking) return `${props.author || 'The model'} is thinking…`
  return lineAt(props.waiting ?? [], waitStep.value) || 'Writing…'
})

// --- Copy ----------------------------------------------------------------------

const copied = ref(false)
async function copy(): Promise<void> {
  await navigator.clipboard.writeText(props.content)
  copied.value = true
  setTimeout(() => (copied.value = false), 1200)
}

// --- Edit ----------------------------------------------------------------------

const editing = ref(false)
const draft = ref('')
const editor = ref<HTMLTextAreaElement | null>(null)

async function startEditing(): Promise<void> {
  draft.value = props.content
  editing.value = true
  await nextTick()
  editor.value?.focus()
}

function saveEdit(): void {
  const text = draft.value.trim()
  if (!text) return
  if (text !== props.content) emit('edit', text)
  editing.value = false
}

function onEditorKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    editing.value = false
  } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    saveEdit()
  }
}

// --- Swipes ----------------------------------------------------------------------

const swipeIndex = computed(() => props.swipes?.index ?? 0)
const swipeCount = computed(() => props.swipes?.count ?? 1)
const onLastSwipe = computed(() => swipeIndex.value === swipeCount.value - 1)

// --- Rewrite: the same reply, changed one way ------------------------------------
// "Write another version" starts over; this keeps what happens and changes how it is
// told (see src/core/prompt/rewrite.ts). The result is a new version, so the one it came
// from is still a click away.

const REWRITE_CHOICES: readonly { kind: Exclude<RewriteKind, 'own'>; label: string; hint: string }[] = [
  { kind: 'shorter', label: 'Shorter', hint: 'The same reply, about half as long' },
  { kind: 'longer', label: 'Longer', hint: 'The same moment, told in more detail' },
  { kind: 'feeling', label: 'More feeling', hint: 'Show more of what the character feels' },
  { kind: 'dialogue', label: 'More dialogue', hint: 'More spoken words, less description' },
]

const rewriteOpen = ref(false)
const rewriteNote = ref('')
const rewriteInput = ref<HTMLInputElement | null>(null)

async function toggleRewrite(): Promise<void> {
  rewriteOpen.value = !rewriteOpen.value
  offOpen.value = false
  if (rewriteOpen.value) {
    await nextTick()
    rewriteInput.value?.focus()
  }
}

function askRewrite(how: Rewrite): void {
  if (props.busy) return
  rewriteOpen.value = false
  offOpen.value = false
  rewriteNote.value = ''
  emit('rewrite', how)
}

// --- "Something's off" -------------------------------------------------------------
// For whoever feels a reply is wrong and does not know what to ask for: they say what
// bothers them, and the app does the rest (see src/core/prompt/problems.ts).

const offOpen = ref(false)
const offPanel = ref<HTMLElement | null>(null)

async function toggleOff(): Promise<void> {
  offOpen.value = !offOpen.value
  rewriteOpen.value = false
  if (!offOpen.value) return
  await nextTick()
  offPanel.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

function submitOwnRewrite(): void {
  const note = rewriteNote.value.trim()
  if (note) askRewrite({ kind: 'own', note })
}

// The choices go away when this is no longer the reply that can be rewritten.
watch(
  () => props.canRegenerate && !props.streaming,
  (can) => {
    if (can) return
    rewriteOpen.value = false
    offOpen.value = false
  },
)

/** Past the last version, the arrow writes a new one, as in SillyTavern. */
function nextSwipe(): void {
  if (!onLastSwipe.value) emit('swipe', swipeIndex.value + 1)
  else if (props.canRegenerate) emit('regenerate')
}
</script>

<template>
  <motion.article
    class="message"
    :class="[role, { bubbles, wide: editing || rewriteOpen || offOpen }]"
    :style="speakerColor ? { '--speaker': speakerColor } : undefined"
    :initial="{ opacity: 0, y: 8 }"
    :animate="{ opacity: 1, y: 0 }"
    :transition="{ duration: 0.22, ease: 'easeOut' }"
  >
    <div class="portrait-side">
      <CharacterAvatar :name="author" :src="portrait" :size="bubbles ? 52 : 40" :round="bubbles" :persona="role === 'user'" />
    </div>

    <div class="body">
      <div class="head">
        <span class="who">
          <span class="author">{{ author }}</span>
          <span v-if="directed" class="directed" :title="`You asked for this: ${directed.hint.toLowerCase()}`">
            <component :is="directed.icon" :size="11" :stroke-width="2.2" />{{ directed.tag }}
          </span>
        </span>
        <span v-if="!streaming && !editing" class="actions" :class="{ speaking: voice && voice !== 'idle' }">
          <button
            v-if="voice"
            type="button"
            class="speak"
            :class="voice"
            :aria-label="voice === 'idle' ? 'Read aloud' : 'Stop reading'"
            :title="voice === 'idle' ? 'Read aloud' : voice === 'loading' ? 'Getting the voice… Click to stop' : 'Stop reading'"
            :aria-pressed="voice !== 'idle'"
            @click="emit('speak')"
          >
            <LoaderCircle v-if="voice === 'loading'" class="spin" :size="14" />
            <!-- While it is heard: three bars that move like a sound level. -->
            <span v-else-if="voice === 'playing'" class="bars" aria-hidden="true"><i /><i /><i /></span>
            <Volume2 v-else :size="14" />
          </button>
          <button v-if="canDraw" type="button" aria-label="Draw this moment" title="Draw this moment" :disabled="busy" @click="emit('draw')">
            <ImagePlus :size="14" />
          </button>
          <button type="button" :aria-label="copied ? 'Copied' : 'Copy message'" title="Copy" @click="copy">
            <Check v-if="copied" :size="14" />
            <Copy v-else :size="14" />
          </button>
          <button type="button" aria-label="Edit message" title="Edit" :disabled="busy" @click="startEditing">
            <Pencil :size="14" />
          </button>
          <button
            v-if="canRegenerate"
            type="button"
            aria-label="Write another version"
            title="Write another version"
            :disabled="busy"
            @click="emit('regenerate')"
          >
            <RefreshCw :size="14" />
          </button>
          <button
            v-if="canDelete"
            type="button"
            aria-label="Delete message"
            title="Delete"
            :disabled="busy"
            @click="emit('delete')"
          >
            <Trash2 :size="14" />
          </button>
        </span>
      </div>

      <form v-if="editing" class="editor" @submit.prevent="saveEdit">
        <textarea ref="editor" v-model="draft" aria-label="Edit message" @keydown="onEditorKeydown" />
        <div class="editor-actions">
          <span class="editor-hint">{{ shortcutKey() }} + Enter to save · Esc to cancel</span>
          <button type="button" class="btn btn-small" @click="editing = false">Cancel</button>
          <button type="submit" class="btn btn-small btn-primary" :disabled="!draft.trim()">Save</button>
        </div>
      </form>

      <template v-else>
        <!-- formatMessage() escapes the text before adding its own tags -->
        <template v-if="content && bubbles">
          <div
            v-for="(part, index) in parts"
            :key="index"
            class="prose part"
            :class="[part.kind, { upright, streaming: streaming && index === parts.length - 1 }]"
            @error.capture="onMediaError"
          >
            <BubbleTail v-if="part.kind === 'said'" class="tail" :right="role === 'user'" />
            <!-- messageParts() escapes the text before adding its own tags -->
            <div class="part-text" v-html="part.html" />
          </div>
        </template>
        <div v-else-if="content" class="prose" :class="{ streaming }" @error.capture="onMediaError" v-html="html" />
        <div v-else class="typing" role="status" :aria-label="waitLabel">
          <BubbleTail v-if="bubbles" class="tail" :right="role === 'user'" />
          <span class="dot" /><span class="dot" /><span class="dot" />
          <Transition name="line" mode="out-in">
            <span :key="waitLabel" class="typing-label">{{ waitLabel }}</span>
          </Transition>
        </div>

        <div v-if="(canSwipe && !streaming) || (canContinue && !streaming) || caption" class="foot">
          <!-- Versions of the last reply: ‹ 2 / 3 › -->
          <div v-if="canSwipe && !streaming" class="swipes">
            <button
              type="button"
              aria-label="Previous version"
              title="Previous version"
              :disabled="busy || swipeIndex === 0"
              @click="emit('swipe', swipeIndex - 1)"
            >
              <ChevronLeft :size="14" :stroke-width="2.2" />
            </button>
            <span class="swipe-count">{{ swipeIndex + 1 }} / {{ swipeCount }}</span>
            <button
              type="button"
              :aria-label="onLastSwipe && canRegenerate ? 'Write another version' : 'Next version'"
              :title="onLastSwipe && canRegenerate ? 'Write another version' : 'Next version'"
              :disabled="busy || (onLastSwipe && !canRegenerate)"
              @click="nextSwipe"
            >
              <ChevronRight :size="14" :stroke-width="2.2" />
            </button>
          </div>
          <!-- The same reply, changed one way -->
          <button
            v-if="canRegenerate && !streaming"
            type="button"
            class="continue"
            :class="{ open: rewriteOpen }"
            title="Write this reply again: shorter, longer, with more feeling…"
            :aria-expanded="rewriteOpen"
            :disabled="busy"
            @click="toggleRewrite"
          >
            <WandSparkles :size="13" :stroke-width="2.2" />Rewrite
          </button>
          <button v-if="canRegenerate && canDraw && !streaming" type="button" class="continue" title="Have a picture drawn of this moment" :disabled="busy" @click="emit('draw')">
            <ImagePlus :size="13" :stroke-width="2.2" />Draw
          </button>
          <!-- Something is wrong with it, and the user need not know what to ask for -->
          <button
            v-if="canRegenerate && !streaming"
            type="button"
            class="continue"
            :class="{ open: offOpen }"
            title="Say what bothers you in this reply, and it is put right"
            :aria-expanded="offOpen"
            :disabled="busy"
            @click="toggleOff"
          >
            <CircleHelp :size="13" :stroke-width="2.2" />Something's off
          </button>
          <!-- The reply ran into the length limit: it stops in the middle of something. -->
          <button
            v-if="canContinue && !streaming"
            type="button"
            class="continue"
            title="This reply reached the length limit before it ended. Write the rest of it."
            :disabled="busy"
            @click="emit('continue')"
          >
            <CornerDownRight :size="13" :stroke-width="2.2" />Continue
          </button>
          <span v-if="caption" class="caption">{{ caption }}</span>
        </div>
        <Transition name="rewrite">
          <div v-if="rewriteOpen && canRegenerate && !streaming" class="rewrite" @keydown.esc="rewriteOpen = false">
            <button
              v-for="choice in REWRITE_CHOICES"
              :key="choice.kind"
              type="button"
              class="rewrite-choice"
              :title="choice.hint"
              :disabled="busy"
              @click="askRewrite({ kind: choice.kind })"
            >
              {{ choice.label }}
            </button>
            <form class="rewrite-own" @submit.prevent="submitOwnRewrite">
              <input
                ref="rewriteInput"
                v-model="rewriteNote"
                type="text"
                maxlength="300"
                placeholder="Or say how… (e.g. angrier, in the rain)"
                aria-label="How to rewrite this reply"
              />
              <button type="submit" class="rewrite-go" :disabled="busy || !rewriteNote.trim()">Go</button>
            </form>
          </div>
        </Transition>
        <Transition name="rewrite">
          <div v-if="offOpen && canRegenerate && !streaming" ref="offPanel" class="off" role="group" aria-label="What is wrong with this reply?" @keydown.esc="offOpen = false">
            <p class="off-title">What's wrong with this reply?</p>
            <div class="off-choices">
              <button
                v-for="choice in PROBLEM_CHOICES"
                :key="choice.id"
                type="button"
                class="off-choice"
                :disabled="busy"
                @click="askRewrite({ kind: 'fix', problem: choice.id })"
              >
                <component :is="choice.icon" :size="15" :stroke-width="2" />
                <span class="off-text">
                  <span class="off-label">{{ choice.label }}</span>
                  <span class="off-hint">{{ choice.hint }}</span>
                </span>
              </button>
            </div>
            <p class="off-foot">It is written again, and the chat keeps to it. This version stays: go back with the arrows.</p>
          </div>
        </Transition>
        <!-- What was done, and what the chat keeps to from now on -->
        <p v-if="fixed && !streaming" class="fixed" role="status">
          <Check :size="13" :stroke-width="2.6" />{{ problemChoice(fixed).done }}
        </p>
        <div v-if="problems?.length && canRegenerate && !streaming && (offOpen || fixed)" class="kept">
          <span>This chat keeps to:</span>
          <span v-for="problem in problems" :key="problem" class="kept-item">
            {{ problemChoice(problem).kept }}
            <button
              type="button"
              :aria-label="`Stop keeping to: ${problemChoice(problem).kept}`"
              title="Stop keeping to this"
              :disabled="busy"
              @click="emit('dropProblem', problem)"
            >
              <X :size="11" :stroke-width="2.6" />
            </button>
          </span>
        </div>
        <slot name="pictures" />
        <p v-if="voiceProblem" class="voice-problem" role="alert">{{ voiceProblem }}</p>
      </template>
    </div>
  </motion.article>
</template>

<style scoped>
.message {
  display: flex;
  gap: 14px;
  padding: 14px;
  border-radius: var(--radius-lg);
  /* Set by the chat when a picture sits behind it; nothing otherwise. */
  background: var(--message-bg, transparent);
}
.message.user {
  background: var(--message-user-bg, var(--bg-card));
}

.portrait-side {
  flex-shrink: 0;
}
.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
}
.who {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.author {
  font-weight: 700;
  color: var(--speaker, var(--accent-soft));
}
/* The character's name in Gloock, like everywhere else; the user's stays in the interface's letters. */
.message:not(.user) .author {
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 400;
}
/* The stage direction the reply was written under. */
.directed {
  height: 18px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border: 1px solid var(--border-field);
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-faint);
  white-space: nowrap;
}
.message.user .author {
  color: #a9cbee;
}

.actions {
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.12s;
}
.message:hover .actions,
.actions:focus-within {
  opacity: 1;
}
.actions button {
  width: 28px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}
.actions button:hover:not(:disabled) {
  background: var(--bg-button);
  color: var(--text);
}

/* While a message is read aloud, its speaker button stays in sight: it is also how to stop. */
.actions.speaking {
  opacity: 1;
}
.message:not(:hover) .actions.speaking:not(:focus-within) button:not(.speak) {
  visibility: hidden;
}
.actions .speak.loading,
.actions .speak.playing {
  background: var(--bg-button);
  color: var(--accent-text);
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.bars {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 12px;
}
.bars i {
  width: 2.5px;
  height: 100%;
  border-radius: 1px;
  background: currentColor;
  transform-origin: center;
  animation: level 0.9s ease-in-out infinite;
}
.bars i:nth-child(2) {
  animation-delay: -0.3s;
}
.bars i:nth-child(3) {
  animation-delay: -0.6s;
}
@keyframes level {
  0%,
  100% {
    transform: scaleY(0.35);
  }
  50% {
    transform: scaleY(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spin,
  .bars i {
    animation: none;
  }
  .bars i:nth-child(2) {
    transform: scaleY(0.6);
  }
}
.voice-problem {
  margin-top: 4px;
  font-size: 12px;
  color: var(--danger-text);
}

.prose,
.editor textarea {
  font-family: var(--font-prose);
  /* Newsreader is small for its size: 17 px reads like 15 px of most serifs */
  font-size: 17px;
  line-height: 1.6;
  color: var(--text-prose);
}
.prose {
  user-select: text;
  cursor: text;
  overflow-wrap: anywhere;
}
.prose :deep(p + p) {
  margin-top: 0.7em;
}
.prose :deep(em) {
  color: var(--text-action);
}
.prose :deep(strong) {
  font-weight: 700;
  color: var(--text);
}
/* What is said out loud: brighter than the telling, with a touch of the character's colour
   (the app's accent, or the speaker's own in a chat with several characters). */
.prose :deep(.say) {
  color: color-mix(in oklab, var(--text) 74%, var(--speaker, var(--accent-soft)));
}
.message.user .prose :deep(.say) {
  color: var(--text);
}
/* A word between asterisks inside what is said is stressed, not an action: it keeps the
   colour of the speech and only turns italic. */
.prose :deep(.say em) {
  color: inherit;
}
/* Pictures and sounds a card puts in its messages (see formatMessage) */
.prose :deep(.media-picture),
.prose :deep(.media-video) {
  display: block;
  max-width: 100%;
  max-height: 420px;
  margin: 4px 0;
  border-radius: var(--radius-md, 10px);
}
.prose :deep(.media-missing) {
  display: inline-block;
  padding: 3px 9px;
  font-family: var(--font-ui, inherit);
  font-size: 12px;
  color: var(--text-faint);
  border: 1px dashed var(--border-field);
  border-radius: var(--radius-md, 10px);
}
.prose :deep(.media-sound) {
  display: block;
  width: 100%;
  max-width: 420px;
  margin: 4px 0;
}
/* A caret at the end of the text while the reply is being written */
.prose.streaming :deep(p:last-child)::after {
  content: '';
  display: inline-block;
  width: 7px;
  height: 1em;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: var(--accent-strong);
  border-radius: 1px;
  animation: blink 1s steps(2) infinite;
}

/* --- Bubbles: the picture at the foot of the message, the characters on the left and the
   user on the right. What is said has a bubble with its tail towards the picture; the
   telling is written straight on the chat, which a veil behind it keeps legible (see
   .chat.bubbles in pages/index.vue). */
.message.bubbles {
  --tone: var(--speaker, var(--accent-soft));
  --bubble-bg: color-mix(in oklab, var(--bg-card) 90%, var(--tone));
  --bubble-line: color-mix(in oklab, var(--bg-card) 52%, var(--tone));
  align-self: flex-start;
  gap: 20px;
  max-width: min(94%, 690px);
  padding: 6px 4px;
  background: none;
}
.message.bubbles.user {
  --tone: #a9cbee;
  --bubble-bg: color-mix(in oklab, var(--bg-card) 72%, #3f86c4);
  --bubble-line: color-mix(in oklab, var(--bg-card) 38%, #6fb2ea);
  align-self: flex-end;
  flex-direction: row-reverse;
}
/* Stretched beside the whole message, so the picture can follow a long one down the screen. */
.bubbles .portrait-side {
  display: flex;
  align-items: flex-end;
}
/* Level with the last bubble, not with the row of buttons below it. */
.message.bubbles:not(.wide):has(.foot) .portrait-side {
  padding-bottom: 38px;
}
.bubbles .portrait-side > :deep(.avatar) {
  position: sticky;
  bottom: 10px;
}
.bubbles .body {
  flex: 0 1 auto;
  align-items: flex-start;
  gap: 9px;
}
.bubbles.user .body {
  align-items: flex-end;
}
.bubbles.wide {
  width: 100%;
}
.bubbles.wide .body {
  flex: 1;
}
.bubbles .editor,
.bubbles .rewrite,
.bubbles .off {
  align-self: stretch;
}
.bubbles .off {
  max-width: none;
  margin-top: 0;
}
.bubbles .rewrite {
  margin-top: 0;
}
.bubbles .head {
  gap: 10px;
  margin: 0 12px -4px;
}
.bubbles.user .head {
  flex-direction: row-reverse;
}
.bubbles .foot {
  flex-wrap: wrap;
  margin-left: 12px;
}

.bubbles .part {
  position: relative;
  max-width: 100%;
  box-sizing: border-box;
}
.bubbles .said,
.bubbles .typing {
  position: relative;
  padding: 13px 21px 14px;
}
/* The bubble itself is a layer under the text, so that its tail can be placed on the very
   same box and their lines meet exactly, at any zoom of the screen. */
.bubbles .said::before,
.bubbles .typing::before {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--bubble-bg);
  border: 1px solid var(--bubble-line);
  border-radius: 27px 27px 27px 4px;
}
.bubbles.user .said::before {
  border-radius: 27px 27px 4px 27px;
}
.bubbles .said {
  color: color-mix(in oklab, var(--text) 84%, var(--tone));
}
.bubbles .told {
  padding: 0 13px;
  font-style: italic;
  color: var(--text-soft);
}
.bubbles .told.upright {
  font-style: normal;
}
.bubbles .told.upright :deep(em) {
  font-style: italic;
}
.bubbles .told :deep(em) {
  color: inherit;
}
/* What a character thinks stands out from the telling around it, italic too */
.bubbles .told :deep(.thought) {
  color: color-mix(in oklab, var(--text-action) 70%, var(--tone));
}
.bubbles .said :deep(em) {
  color: inherit;
}
.bubbles .said :deep(.aside) {
  font-style: italic;
  color: color-mix(in oklab, var(--text-action) 78%, var(--tone));
}
.bubbles .tail {
  color: var(--bubble-line);
  fill: var(--bubble-bg);
}
.bubbles .part-text,
.bubbles .typing .dot,
.bubbles .typing-label {
  position: relative;
}
.bubbles .typing-label {
  color: var(--text-muted);
}

.editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.editor textarea {
  /* The box grows with its text, no script needed. */
  field-sizing: content;
  min-height: 3lh;
  max-height: 50vh;
  padding: 10px 12px;
  resize: none;
  background: var(--bg-sunken);
  border: 1px solid var(--border-input);
  border-radius: var(--radius-md);
  user-select: text;
}
.editor textarea:focus {
  outline: none;
  border-color: var(--accent-strong);
}
.editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.editor-hint {
  flex: 1;
  font-size: 11px;
  color: var(--text-ghost);
}

.typing {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 0;
}
.typing-label {
  margin-left: 6px;
  font-size: 12px;
  font-style: italic;
  color: var(--text-faint);
}
/* The next line comes up softly where the last one was. */
.line-enter-active,
.line-leave-active {
  transition:
    opacity 0.28s ease,
    transform 0.28s ease;
}
.line-enter-from {
  opacity: 0;
  transform: translateY(3px);
}
.line-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
.typing .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-faint);
  animation: pulse 1.2s ease-in-out infinite;
}
.typing .dot:nth-child(2) {
  animation-delay: 0.15s;
}
.typing .dot:nth-child(3) {
  animation-delay: 0.3s;
}

.foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 2px;
}

.swipes {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
}
.swipes button {
  width: 26px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: var(--radius-pill);
  color: var(--accent-soft);
}
.swipes button:hover:not(:disabled) {
  background: var(--bg-selected);
}
.swipe-count {
  min-width: 34px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-soft);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.continue {
  height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-soft);
}
.continue:hover:not(:disabled) {
  background: var(--bg-selected);
}

.caption {
  font-size: 11px;
  color: var(--text-ghost);
}

.continue.open {
  background: var(--bg-selected);
  border-color: var(--accent-strong);
}
.rewrite {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.rewrite-choice {
  height: 28px;
  padding: 0 12px;
  background: transparent;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: 600;
  color: var(--text-soft);
}
.rewrite-choice:hover:not(:disabled) {
  background: var(--bg-selected);
  color: var(--accent-soft);
  border-color: var(--accent-strong);
}
.rewrite-own {
  flex: 1 1 220px;
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  height: 28px;
  padding: 0 3px 0 12px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
}
.rewrite-own:focus-within {
  border-color: var(--accent-strong);
}
.rewrite-own input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  font: inherit;
  font-size: 12px;
  color: var(--text);
}
.rewrite-own input::placeholder {
  color: var(--text-ghost);
}
.rewrite-go {
  height: 22px;
  padding: 0 10px;
  background: var(--accent);
  border: none;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 700;
  color: #fff;
}
.rewrite-go:disabled {
  opacity: 0.4;
}
/* "Something's off": what is wrong, said the way one would say it. */
.off {
  max-width: 560px;
  margin-top: 10px;
  padding: 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
}
.off-title {
  margin: 0 4px 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.off-choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 4px;
}
.off-choice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 10px;
  background: transparent;
  border: none;
  border-radius: var(--radius-md);
  text-align: left;
  color: var(--text-soft);
}
.off-choice svg {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--accent-soft);
}
.off-choice:hover:not(:disabled),
.off-choice:focus-visible {
  background: var(--bg-button);
  color: var(--text);
}
.off-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.off-label {
  font-size: 13px;
  font-weight: 600;
}
.off-hint,
.off-foot {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--text-faint);
}
.off-foot {
  margin: 8px 4px 0;
}
.fixed {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 12.5px;
  color: var(--success-text);
}
.kept {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-muted);
}
.kept-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 4px 0 10px;
  background: var(--bg-button);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  color: var(--text-soft);
}
.kept-item button {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: var(--text-muted);
}
.kept-item button:hover:not(:disabled) {
  background: var(--bg-selected);
  color: var(--text);
}
.rewrite-enter-active,
.rewrite-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
.rewrite-enter-from,
.rewrite-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
@keyframes pulse {
  0%,
  100% {
    opacity: 0.3;
  }
  50% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .typing .dot,
  .prose.streaming :deep(p:last-child)::after {
    animation: none;
  }
  .line-enter-active,
  .line-leave-active,
  .rewrite-enter-active,
  .rewrite-leave-active {
    transition: none;
  }
}
</style>
