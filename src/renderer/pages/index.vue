<script setup lang="ts">
import { Plus, Sparkles, Trash2, X } from '@lucide/vue'
import { readableScenario } from '@core/cards/scenarioText'
import { applyMacros } from '@core/prompt/macros'
import { detectMood, type Mood } from '@core/mood/detectMood'
import { seededRandom, waitingLines } from '@core/mood/waiting'
import { MAX_CHAT_MEMBERS, type Character, type ChatMessage as Message } from '@shared/types'

// The chat screen: character list, conversation, character details.

const charactersStore = useCharactersStore()
const chatStore = useChatStore()
const voiceStore = useVoiceStore()
const picturesStore = usePicturesStore()
const settingsStore = useSettingsStore()
const { confirm } = useConfirm()
const contextUsage = useContextUsage()
const characterEditor = useCharacterEditor()

// The first time the chat screen is seen, a short tour shows what is where. It waits
// for the screen to settle: the first message slides in, the colours fade.
const tour = useTour()
const router = useRouter()
onMounted(() => {
  if (settingsStore.settings.tourDone || !charactersStore.active) return
  setTimeout(() => {
    if (!settingsStore.settings.tourDone && router.currentRoute.value.path === '/') tour.start()
  }, 700)
})

/** Null when the library is empty: the screen then invites to import a card. */
const character = computed(() => charactersStore.active)

/**
 * A picture behind the chat. It fills the whole window, behind the floating panels and
 * under the title bar too, instead of stopping at the edges of the chat (Vivien, 21
 * December). The title bar reads the class to let it show through.
 */
const withBackdrop = computed(() => !!character.value && settingsStore.appearance.background !== 'none')
watchEffect(() => document.documentElement.classList.toggle('chat-backdrop', withBackdrop.value))
onUnmounted(() => document.documentElement.classList.remove('chat-backdrop'))

/** A long scenario shows its first lines; the rest opens on demand, and closes again with another chat. */
const scenarioOpen = ref(false)
const scenarioIsLong = computed(() => scenario.value.length > 260 || scenario.value.includes('\n'))
watch(
  () => chatStore.activeChatId,
  () => (scenarioOpen.value = false),
)

const scenario = computed(() =>
  // A scene of a story pack takes its place: the card's own would contradict it.
  character.value && !chatStore.activeChat?.ownScene
    ? applyMacros(readableScenario(character.value.scenario), { char: character.value.name, user: settingsStore.persona.name })
    : '',
)

interface Row extends Message {
  streaming: boolean
  thinking: boolean
  remembering: boolean
}

// Saved messages, plus the reply being written. That reply takes the place of the
// message with the same id (a new version of the last reply), or comes last (a new
// reply). Either way the id does not change once it is saved, so Vue updates the
// row in place without re-animating it.
const rows = computed<Row[]>(() => {
  const reply = chatStore.streamingReply
  const list: Row[] = chatStore.messages
    .filter((message) => message.id !== reply?.id)
    .map((message) => ({ ...message, streaming: false, thinking: false, remembering: false }))

  if (reply) {
    list.push({
      id: reply.id,
      role: 'assistant',
      characterId: reply.characterId,
      content: reply.text,
      createdAt: 0,
      streaming: true,
      thinking: reply.thinking,
      remembering: reply.remembering,
      direction: reply.direction,
    })
  }
  return list
})

// --- Before the reply starts ------------------------------------------------------
// The row says who is about to speak and how they are ("Lyra hesitates…"), from the mood
// of their last reply (src/core/mood/waiting.ts). Only while nothing is written yet.

const moodsStore = useMoodsStore()
const { colorOf } = useSpeakerColors()

/** In a chat with several characters, each one's name and words have a colour of their own. */
function speakerColorOf(row: Row): string | undefined {
  if (!chatStore.isScene || row.role !== 'assistant') return undefined
  const speaker = speakerOf(row)
  return speaker ? colorOf(speaker) : undefined
}

/** The mood of the last reply this character wrote before the one being written, if any is known. */
function moodBefore(characterId: string, replyId: string): Mood | null {
  if (!settingsStore.appearance.moods) return null
  const chatId = chatStore.activeChatId
  const own = character.value?.id
  const before = chatStore.messages
    .filter((message) => message.id !== replyId && message.role === 'assistant' && (message.characterId ?? own) === characterId)
    .at(-1)
  if (!before || !chatId) return null
  // The panel has usually read it already, with the embedding model too; the words do otherwise.
  const read = moodsStore.of(chatId, characterId, before.id)
  return read !== undefined ? read : detectMood(before.content, { userName: settingsStore.persona.name })
}

/** The mood of the last reply in the chat, for the light of the scene behind it (see ChatBackdrop). */
const sceneMood = computed<Mood | null>(() => {
  if (!settingsStore.appearance.ambiance) return null
  const chatId = chatStore.activeChatId
  const last = chatStore.messages.filter((message) => message.role === 'assistant').at(-1)
  if (!last || !chatId) return null
  const speakerId = last.characterId ?? character.value?.id ?? ''
  const read = moodsStore.of(chatId, speakerId, last.id)
  return read !== undefined ? read : detectMood(last.content, { userName: settingsStore.persona.name })
})

const waiting = computed<string[]>(() => {
  const reply = chatStore.streamingReply
  if (!reply || reply.text) return []
  const speaker = charactersStore.characters.find((item) => item.id === reply.characterId)
  // Another version of a reply gets other lines than the last one did.
  const versions = chatStore.messages.find((message) => message.id === reply.id)?.swipes?.count ?? 0
  return waitingLines({
    name: speaker?.name ?? character.value?.name ?? '',
    mood: moodBefore(reply.characterId, reply.id),
    direction: reply.direction,
    rewrite: reply.rewrite,
    random: seededRandom(`${reply.id}:${versions}`),
  })
})

// --- Several characters in one chat ----------------------------------------------

/** The character who wrote a reply. A reply without one on record was written by the chat's own. */
function speakerOf(row: Row): Character | null {
  if (row.role === 'user') return null
  const id = row.characterId ?? character.value?.id
  return charactersStore.characters.find((item) => item.id === id) ?? null
}

/** The name on a message: who wrote it now, or the name it was written under if they are gone. */
function authorOf(row: Row): string {
  if (row.role === 'user') return row.author ?? settingsStore.persona.name
  return speakerOf(row)?.name ?? row.author ?? character.value?.name ?? ''
}

/** The characters that can still be added to this chat. */
const addable = computed(() => {
  const present = new Set(chatStore.members.map((member) => member.character.id))
  return charactersStore.ordered.filter((item) => !present.has(item.id))
})
const sceneIsFull = computed(() => chatStore.members.length >= MAX_CHAT_MEMBERS)

/** "with Professor Quill and Mara": who else is in the chat, under the title. */
const sceneCaption = computed(() => {
  const names = chatStore.members.slice(1).map((member) => member.character.name)
  if (names.length === 0) return ''
  return `with ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`
})

/** The character's opening message, when the chat has one. It comes from the card, not from the model. */
const greetingId = computed(() => {
  const first = chatStore.messages[0]
  return first?.role === 'assistant' ? first.id : null
})
/** The last message, when it is a reply and not the greeting: the model can write other versions of it. */
const lastReplyId = computed(() => {
  const last = chatStore.messages.at(-1)
  return last?.role === 'assistant' && last.id !== greetingId.value ? last.id : null
})

/**
 * Versions can be browsed on the last reply, and on the greeting while nothing
 * else has been said: that is how one of the card's other greetings is picked.
 */
function canSwipe(row: Row): boolean {
  if (row.id === lastReplyId.value) return true
  return row.id === greetingId.value && chatStore.messages.length === 1 && (row.swipes?.count ?? 1) > 1
}

/**
 * The character being heard writes without quotes nor asterisks, going by their last
 * finished message: in bubbles, their reply is then a bubble from its first word.
 */
const plainTalker = computed(() => {
  const reply = chatStore.streamingReply
  if (!reply || settingsStore.appearance.chatLayout !== 'bubbles') return false
  const own = character.value?.id
  const last = chatStore.messages
    .filter((message) => message.id !== reply.id && message.role === 'assistant' && (message.characterId ?? own) === reply.characterId)
    .at(-1)
  return !!last && !tellsApart(last.content)
})

function caption(row: Row): string | undefined {
  return row.meta ? `${row.meta.model} · ${formatDuration(row.meta.durationMs)}` : undefined
}

/** "Oct 5, 14:32 · 12 messages": how a chat is named in the chat picker. */
async function deleteChat(): Promise<void> {
  const confirmed = await confirm({
    title: 'Delete this chat?',
    message: `Its ${chatStore.messages.length} messages will be gone for good. Your other chats with ${character.value?.name} are kept.`,
    confirmLabel: 'Delete chat',
  })
  if (confirmed) await chatStore.deleteChat()
}

// Deleting a message also deletes what came after it: the chat goes back to that point.
async function deleteMessage(row: Row): Promise<void> {
  const after = chatStore.messages.length - 1 - chatStore.messages.findIndex((message) => message.id === row.id)
  const versions = row.swipes ? ` All ${row.swipes.count} versions of this reply go with it.` : ''

  const confirmed = await confirm(
    after === 0
      ? { title: 'Delete this message?', message: `It will be gone for good.${versions}`, confirmLabel: 'Delete message' }
      : {
          title: `Delete this message and the ${after === 1 ? 'one' : after} after it?`,
          message: `The chat goes back to just before this message. These ${after + 1} messages will be gone for good.`,
          confirmLabel: `Delete ${after + 1} messages`,
        },
  )
  if (confirmed) await chatStore.deleteMessage(row.id)
}

/** Under the name: who else is there, and the story pack the chat comes from. */
const packsStore = usePacksStore()
const underName = computed(() => {
  const pack = packsStore.find(chatStore.activeChat?.packId ?? '')
  return pack ? `In ${pack.name}${sceneCaption.value ? `, ${sceneCaption.value}` : ''}` : sceneCaption.value
})

const scroller = ref<HTMLElement | null>(null)
// The announcement of new tags takes room above the message box: it counts as a change too.
useStickToBottom(scroller, () => [rows.value.length, chatStore.streamingReply?.text, chatStore.activeChatId, chatStore.noticed])
</script>

<template>
  <div class="screen" :class="{ 'with-backdrop': withBackdrop }">
    <ChatBackdrop v-if="character" :character="character" :mood="sceneMood" />
    <AppSidebar />

    <main v-if="character" class="chat" :class="{ 'with-backdrop': withBackdrop, bubbles: settingsStore.appearance.chatLayout === 'bubbles' }">
      <header class="header drag">
        <div class="heading">
          <span class="name">{{ character.name }}</span>
          <span class="tagline">{{ underName || character.tagline }}</span>
        </div>

        <!-- Earlier chats with this character. Shown once there is more than one. -->
        <ChatPicker
          v-if="chatStore.chats.length > 1"
          :chats="chatStore.chats"
          :active-id="chatStore.activeChatId"
          :disabled="chatStore.isBusy"
          @pick="(id) => chatStore.openChat(id)"
        />

        <!-- Opens a panel of the characters who can join, with their picture and who they are -->
        <AddCharacterMenu
          :characters="addable"
          :disabled="chatStore.isBusy || sceneIsFull || addable.length === 0"
          :places-left="MAX_CHAT_MEMBERS - chatStore.members.length"
          :user-name="settingsStore.persona.name"
          :title="
            sceneIsFull
              ? `A chat can hold ${MAX_CHAT_MEMBERS} characters at most`
              : addable.length === 0
                ? 'There is no other character to add'
                : 'Bring another character into this chat'
          "
          @pick="chatStore.addMember($event)"
        />

        <button
          type="button"
          class="btn btn-small"
          :disabled="!chatStore.canStartNew"
          @click="chatStore.startNew()"
        >
          <Plus :size="14" :stroke-width="2" />New chat
        </button>
        <button
          type="button"
          class="btn btn-small icon-button"
          aria-label="Delete this chat"
          title="Delete this chat"
          :disabled="chatStore.isBusy"
          @click="deleteChat"
        >
          <Trash2 :size="14" :stroke-width="2" />
        </button>
      </header>

      <SceneBar v-if="chatStore.isScene" />

      <section ref="scroller" class="messages">
        <!-- :key resets the list (and its entrance animations) when the chat changes -->
        <div :key="chatStore.activeChatId ?? character.id" class="column">
          <!-- Where the story starts: a short note above the first message. A long one opens on demand. -->
          <aside v-if="scenario" class="scenario" :class="{ open: scenarioOpen }">
            <span class="scenario-label">The scene</span>
            <p class="scenario-text">{{ scenario }}</p>
            <button v-if="scenarioIsLong" type="button" class="scenario-more" @click="scenarioOpen = !scenarioOpen">
              {{ scenarioOpen ? 'Show less' : 'Show all' }}
            </button>
          </aside>

          <ChatMessage
            v-for="row in rows"
            :key="row.id"
            :role="row.role"
            :author="authorOf(row)"
            :portrait="speakerOf(row)?.portraitUrl"
            :content="row.content"
            :streaming="row.streaming"
            :thinking="row.thinking"
            :remembering="row.remembering"
            :waiting="row.streaming ? waiting : undefined"
            :direction="row.direction"
            :caption="caption(row)"
            :speaker-color="speakerColorOf(row)"
            :plain-talker="row.streaming && plainTalker"
            :swipes="row.swipes"
            :can-swipe="canSwipe(row)"
            :can-regenerate="row.id === lastReplyId"
            :can-continue="chatStore.canContinue && row.id === chatStore.messages.at(-1)?.id"
            :can-delete="row.id !== greetingId"
            :problems="chatStore.problems"
            :fixed="chatStore.lastFix?.messageId === row.id ? chatStore.lastFix.problem : undefined"
            :busy="chatStore.isBusy"
            :voice="voiceStore.enabled && row.role === 'assistant' && !row.streaming ? voiceStore.stateOf(voiceStore.messageKey(row.id)) : undefined"
            :voice-problem="voiceStore.problem?.key === voiceStore.messageKey(row.id) ? voiceStore.problem.message : undefined"
            :can-draw="picturesStore.enabled && row.role === 'assistant' && !row.streaming"
            @draw="picturesStore.open(chatStore.activeChatId!, row.id)"
            @speak="voiceStore.toggleMessage(row.id, row.content, speakerOf(row) ?? character)"
            @regenerate="chatStore.regenerate()"
            @rewrite="(how) => chatStore.rewrite(how)"
            @drop-problem="(problem) => chatStore.dropProblem(problem)"
            @continue="chatStore.continueReply()"
            @swipe="(index) => chatStore.selectSwipe(row.id, index)"
            @edit="(content) => chatStore.editMessage(row.id, content)"
            @delete="deleteMessage(row)"
          >
            <template #pictures>
              <MessagePictures :message-id="row.id" :name="authorOf(row)" :pictures="row.pictures ?? []" />
            </template>
          </ChatMessage>

          <!-- A card without an opening message: the user speaks first -->
          <p v-if="rows.length === 0" class="no-greeting">
            {{ character.name }} has no opening message. Write the first one.
          </p>

          <p v-if="chatStore.activeError" class="notice error" role="alert">
            <span>{{ chatStore.activeError }}</span>
            <span class="notice-actions">
              <button v-if="chatStore.canRetry" type="button" class="btn btn-small" @click="chatStore.retry()">
                Try again
              </button>
              <RouterLink to="/settings/generation">Generation settings</RouterLink>
              <RouterLink to="/settings/connection">Connection settings</RouterLink>
            </span>
          </p>
          <!-- The last message is the user's and nothing is being written: a reply is missing
               (the reply was deleted, or the app was closed while it was being written). -->
          <p v-else-if="chatStore.canRetry" class="notice">
            <span>
              {{ chatStore.isScene ? 'No one has replied to this message yet.' : `${character.name} has not replied to this message.` }}
            </span>
            <span class="notice-actions">
              <button type="button" class="btn btn-small" @click="chatStore.retry()">Generate a reply</button>
            </span>
          </p>
        </div>
      </section>

      <!-- "Learn my tastes" just added tags: said out loud, so nothing is learned behind the user's back -->
      <p v-if="chatStore.noticed" class="noticed" role="status">
        <Sparkles :size="13" :stroke-width="2" />
        <span class="noticed-text">
          Noted about how you play:
          <span v-for="tag in chatStore.noticed.likes" :key="`+${tag}`" class="noticed-tag">enjoys {{ tag }}</span>
          <span v-for="tag in chatStore.noticed.dislikes" :key="`-${tag}`" class="noticed-tag">does not enjoy {{ tag }}</span>
        </span>
        <RouterLink to="/settings/adapt" @click="chatStore.dismissNoticed()">Review</RouterLink>
        <button type="button" aria-label="Dismiss" title="Dismiss" @click="chatStore.dismissNoticed()">
          <X :size="12" :stroke-width="2.2" />
        </button>
      </p>

      <ChatComposer
        :key="chatStore.activeChatId ?? character.id"
        v-model:draft="chatStore.draft"
        :persona-name="settingsStore.persona.name"
        :busy="chatStore.isBusy"
        :context="contextUsage"
        :more-hint="
          chatStore.isScene ? 'The scene goes on without waiting for you' : `${character.name} carries on without waiting for you`
        "
        @send="chatStore.send"
        @more="chatStore.goOn()"
        @direct="chatStore.direct"
        @stop="chatStore.stop"
      />
    </main>

    <main v-else class="chat empty">
      <div class="header drag" />
      <div class="empty-body">
        <h1 class="title-serif">No characters yet</h1>
        <p>Pick a ready-to-play story in the library, import a character card, or write your own character.</p>
        <div class="empty-actions">
          <RouterLink to="/library" class="btn">Open the library</RouterLink>
          <button type="button" class="btn btn-primary" @click="characterEditor.open(null)">
            <Plus :size="14" :stroke-width="2" />New character
          </button>
        </div>
      </div>
    </main>

    <CharacterPanel v-if="character" :character="chatStore.onStage ?? character" />
  </div>
</template>

<style scoped>
.screen {
  position: relative;
  display: flex;
  height: 100%;
}
/* The picture behind the chat covers the whole window, up under the title bar. */
.screen > .backdrop {
  top: calc(-1 * var(--window-bar-height));
}
/* Its bottom is darker across the whole width, so the small print under the message box
   stays legible and the corners match the middle. */
.screen > .backdrop::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 190px;
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--bg-app) 78%, transparent) 62%);
}
/* The panels stand in front of it… */
.screen > :not(.backdrop) {
  position: relative;
  z-index: 1;
}
/* …and let a little of it through: it is already blurred, so no blur of their own is needed
   (that would make the graphics card work on every frame of the drifting light). */
.screen.with-backdrop > .sidebar,
.screen.with-backdrop > .panel {
  background: color-mix(in srgb, var(--bg-panel) 82%, transparent);
  border-color: color-mix(in srgb, var(--border-hover) 55%, transparent);
}

.chat {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
/* Everything in the chat stands in front of its backdrop. */
.chat > :not(.backdrop) {
  position: relative;
  z-index: 1;
}
/* The header's menus (earlier chats, add a character) open over the messages below it. */
.chat > .header {
  z-index: 3;
}
/* With a picture behind, what is read gets a panel of its own: the picture shows around
   the text, never through it. The components read these variables (ChatMessage,
   ChatComposer, SceneBar). */
.chat.with-backdrop {
  --message-bg: color-mix(in srgb, var(--bg-app) 76%, transparent);
  --message-user-bg: color-mix(in srgb, var(--bg-card) 88%, transparent);
  --bar-bg: color-mix(in srgb, var(--bg-app) 72%, transparent);
  /* No shade of its own under the message box: the backdrop darkens its whole bottom edge
     instead, corners included (see .screen > .backdrop::after). */
  --composer-bg: none;
}
/* In bubbles, the telling has no panel of its own: a veil behind the whole column keeps it
   legible, gone before it reaches the side panels. */
.chat.with-backdrop.bubbles::before {
  content: '';
  position: absolute;
  /* Up under the title bar, like the picture. */
  inset: calc(-1 * var(--window-bar-height)) 0 0;
  z-index: 0;
  background: linear-gradient(
    to right,
    transparent,
    color-mix(in srgb, var(--bg-app) 68%, transparent) 12%,
    color-mix(in srgb, var(--bg-app) 68%, transparent) 88%,
    transparent
  );
  pointer-events: none;
}
.chat.bubbles .column {
  gap: 14px;
}
.chat.with-backdrop .scenario {
  background: var(--message-bg);
  border: none;
  border-radius: var(--radius-lg);
}

.header {
  height: var(--titlebar-height);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 20px;
}
.heading {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  margin-right: 4px;
}
.name {
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 400;
  line-height: 1.2;
  /* One line, whatever the name: the header keeps its height. */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tagline {
  font-size: 12px;
  color: var(--text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icon-button {
  width: 30px;
  padding: 0;
}

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 24px 14px 8px;
}
.column {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 760px;
  margin: 0 auto;
}

.scenario {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-width: 560px;
  margin: 0 auto 14px;
  padding: 12px 18px 10px;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  text-align: center;
}
.scenario-label {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--accent-text);
}
.scenario-text {
  margin: 0;
  font-family: var(--font-prose);
  font-size: 15px;
  font-style: italic;
  line-height: 1.55;
  color: var(--text-dim);
  white-space: pre-line;
  /* Three lines until opened. */
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.scenario.open .scenario-text {
  display: block;
}
.scenario-more {
  padding: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-faint);
  background: none;
  border: none;
}
.scenario-more:hover {
  color: var(--text);
  text-decoration: underline;
}

.no-greeting {
  padding: 24px 14px;
  color: var(--text-faint);
  text-align: center;
}

.notice {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 4px 14px;
  padding: 12px 14px;
  background: var(--bg-panel);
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
.notice-actions {
  display: flex;
  align-items: center;
  gap: 14px;
}
.notice a {
  font-weight: 600;
}

.noticed {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 28px;
  padding: 7px 8px 7px 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius);
  font-size: 12px;
  color: var(--text-muted);
}
.noticed svg {
  flex-shrink: 0;
  color: var(--accent-soft);
}
.noticed-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.noticed-tag {
  padding: 1px 8px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  color: var(--text-soft);
}
.noticed a {
  font-weight: 600;
}
.noticed button {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: var(--text-faint);
}
.noticed button:hover {
  background: var(--bg-selected);
  color: var(--text);
}

.empty .header {
  border-bottom: none;
}
.empty-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding-bottom: 80px;
}
.empty-body h1 {
  font-size: 26px;
}
.empty-body p {
  margin-bottom: 8px;
  color: var(--text-muted);
}
.empty-actions {
  display: flex;
  gap: 10px;
}
</style>
