// Types used on both sides of the bridge (main process and Vue app).
// Keep this file free of imports so either side can use it.

/**
 * A character as the app uses it. On disk it is a character card file
 * (SillyTavern format, .png or .json) in the app's `characters` folder.
 */
/** Who wrote a character card, as the card says: credited wherever the character is shown. */
export interface CardCreator {
  name: string
  /** Where to find them (their page, their profile), when the card gives one. Always http(s). */
  link?: string
}

export interface Character {
  /** The card's file name without its extension. */
  id: string
  name: string
  /** One line shown in lists and under the name. */
  tagline: string
  description: string
  personality: string
  scenario: string
  /** The greeting that opens every new chat. */
  firstMessage: string
  /** Other greetings the chat can open with instead. Shown as versions of the first message. */
  alternateGreetings: string[]
  /** Sample dialogue from the card, shown to the model as a style guide. */
  exampleMessages: string
  /** Instructions the card brings for the model. They take the place of the app's system prompt. */
  systemPrompt: string
  /** Instructions the card wants repeated after the conversation, right before the model replies. */
  postHistoryInstructions: string
  tags: string[]
  /** The card's lorebook: notes about its world, sent only when the chat mentions them. */
  lorebook: Lorebook | null
  /** Who wrote the card, when it says. Read only: the editor does not change it. */
  creator?: CardCreator
  /** Present when the user marked this character as one they like. Kept in the card, where SillyTavern keeps it too. */
  favorite?: boolean
  /** Saved from another character with "Save as new character": that one's name. Kept in the card. */
  copyOf?: string
  /** The voice the user gave this character, for each voice service they used. Kept in the card. */
  voices?: Partial<Record<VoiceService, VoiceChoice>>
  /** The world this character shares with others, by its id. Kept in the card. The world itself may be gone. */
  worldId?: string
  /** Address of the card's picture, when the card is a .png. */
  portraitUrl?: string
  /** When the last message was exchanged with this character. */
  lastChatAt?: number
}

/** What the character editor lets the user write. Everything else in a card file is kept as it is. */
export type CharacterDraft = Pick<
  Character,
  | 'name'
  | 'tagline'
  | 'description'
  | 'personality'
  | 'scenario'
  | 'firstMessage'
  | 'alternateGreetings'
  | 'exampleMessages'
  | 'systemPrompt'
  | 'postHistoryInstructions'
  | 'tags'
> & {
  /**
   * Who wrote the card, as the user signs it: written to the card's `creator`, which every
   * app shows. Left out, the card's creator is not touched (a partner's card keeps its credit).
   */
  creatorName?: string
  /**
   * The lorebook entries, when the editor changed them. Left out, the card's lorebook
   * is not touched at all.
   */
  lorebookEntries?: LorebookEntry[]
  /** The world the character is in; null for none. Left out, the card's is not touched. */
  worldId?: string | null
}

/**
 * A world several characters share: notes like those of a lorebook, written once and known
 * to everyone in it (see src/main/worlds.ts). A character is in one world at most.
 */
export interface World {
  id: string
  name: string
  entries: LorebookEntry[]
}

/** A world as the editor sends it. */
export interface WorldDraft {
  /** Null for a new one. */
  id: string | null
  name: string
  entries: LorebookEntry[]
  /** Everyone in it, by id: those who are not there yet join it, those left out leave it. */
  members: string[]
}

/**
 * A story pack: several characters, the world they share and scenes to start from, in one
 * file (see src/core/packs/pack.ts). Its characters become ordinary characters of the
 * library, played alone like any other; the pack adds the scenes they play together.
 */
export interface StoryPack {
  id: string
  name: string
  /** What it is about, in a sentence. */
  line: string
  author: string
  /** Made by the user, from their own characters: it can be edited. */
  own: boolean
  /** In the library. False while a file is only being looked at. */
  added: boolean
  members: PackMember[]
  scenes: PackScene[]
  /** The pack's own notes, when it was made here: everyone knows them in the chats the pack opens, and nowhere else. */
  notes: LorebookEntry[]
  worlds: { name: string; /** The pack's own notes, not a world of the library. */ inPack?: boolean; notes: number; /** What some of the notes are about. */ topics: string[]; /** Members who know it, by key. */ members: string[] }[]
  coverUrl?: string
}

export interface PackMember {
  /** Names the member inside the pack: not a character id. */
  key: string
  name: string
  tagline: string
  portraitUrl?: string
  /** How many openings of their own they have. */
  openings: number
  /** Their first message, as the card has it. */
  firstMessage: string
  /** The character of the library this is; null when it was left out, or deleted since. */
  characterId: string | null
}

export interface PackScene {
  id: string
  title: string
  /** The message the chat opens on, told by the first of `members`. */
  text: string
  /** Keys of the members in it. */
  members: string[]
  /** The user has written in the chat this scene opened: it can be gone back to. */
  started: boolean
  /** When something was last said in that chat. */
  playedAt?: number
}

/** A pack as it is made in the app. Characters are named by their id. */
export interface PackDraft {
  /** Null for a new one. */
  id: string | null
  name: string
  line: string
  author: string
  members: string[]
  /** What everyone in it knows, in this pack only: their cards are not touched. */
  notes: LorebookEntry[]
  scenes: { /** Null for a new one. */ id: string | null; title: string; text: string; members: string[]; /** The chat this scene was taken from: "Continue" goes back to it. */ chatId?: string }[]
}

/** What the model reads of a character to write a note they know. */
export type NoteAuthor = Pick<Character, 'name' | 'tagline' | 'description' | 'personality'>

/** Asks the model for one note (see src/core/cards/writeNote.ts, which says what each field is). */
export interface WriteNoteRequest {
  /** As for WriteCharacterRequest. */
  requestId: string
  characters: NoteAuthor[]
  shared: boolean
  about: string
  known: string[]
  scenes: string[]
}

/** Asks the model for the first message of a scene (see sceneRequest). */
export interface WriteSceneRequest {
  /** As for WriteCharacterRequest. */
  requestId: string
  title: string
  /** Who is in it, by id: the first one tells it. */
  members: string[]
  /** What everyone in the pack knows. */
  notes: string[]
  /** What the other scenes of the pack are called. */
  others: string[]
}

/** One note of a lorebook. It is added to the prompt when one of its keys appears in the recent messages. */
export interface LorebookEntry {
  name: string
  /** Words (or /regular expressions/) that bring this entry in. */
  keys: string[]
  /** With `selective`, one of these must appear too. */
  secondaryKeys: string[]
  selective: boolean
  /** Always in the prompt, whatever the chat says. */
  constant: boolean
  enabled: boolean
  caseSensitive: boolean
  content: string
  /** Entries with a higher number are placed later, and are the last to go when room is short. */
  insertionOrder: number
  /** Before or after the character's own description. */
  position: 'before_char' | 'after_char'
  /**
   * Where the entry sits in the card file's list, so that saving an edit can find it
   * again and keep what the app does not show. Null for an entry added in the editor.
   */
  source: number | null
}

export interface Lorebook {
  name: string
  /** How many of the latest messages are searched for keys. Null = the app's default. */
  scanDepth: number | null
  /** The most tokens the entries may take together. Null = the app's default. */
  tokenBudget: number | null
  entries: LorebookEntry[]
}

export interface ImportResult {
  imported: Character[]
  /** Files that could not be read as character cards, and why. */
  failed: { file: string; error: string }[]
}

/** Who the user plays in the chats. There can be several; one is in use at a time. */
export interface Persona {
  id: string
  name: string
  description: string
}

export type ChatRole = 'user' | 'assistant'

/**
 * A stage direction given to a reply with one click: something unexpected happens,
 * the scene moves somewhere else, or time passes. See src/core/prompt/direction.ts.
 */
export type SceneDirection = 'event' | 'place' | 'time'

export interface ChatMessage {
  id: string
  role: ChatRole
  content: string
  createdAt: number
  /**
   * The name the message was written under: the persona for the user's messages, the
   * character for replies. Kept so that a message still has a name when its persona
   * or its character is gone.
   */
  author?: string
  /** For replies: which character wrote it. Missing on old messages: the chat's own character. */
  characterId?: string
  /** Filled for replies once generation ends. */
  meta?: { model: string; durationMs: number }
  /**
   * The reply ran into the length limit before the model was done: it stops in the
   * middle of something, and the rest can be asked for ("Continue").
   */
  cut?: boolean
  /** The stage direction this reply was written under. Its other versions follow it too. */
  direction?: SceneDirection
  /**
   * Present when a reply has several versions ("swipes", as SillyTavern calls them).
   * `content` and `meta` are those of the version at `index`.
   */
  swipes?: { index: number; count: number }
  /** The pictures drawn of this message, oldest first. */
  pictures?: ChatPicture[]
}

/** A picture drawn of a message (see src/main/pictures.ts). Shown at card://picture/<id>. */
export interface ChatPicture {
  id: string
  /** The keywords it was drawn from. */
  text: string
  createdAt: number
  engine?: Exclude<PictureSettings['engine'], 'off'>
  model?: string
  costUsd?: number
}

/** A character taking part in a chat. */
export interface ChatMember {
  characterId: string
  /** Stays in the background: only speaks when asked to, not when everyone takes a turn. */
  quiet: boolean
}

/**
 * Who answers the user's message when a chat has several characters:
 * - round: each character in turn (those that are not `quiet`)
 * - last:  the character who spoke last
 */
export type TurnMode = 'round' | 'last'

/** One conversation with a character. A character can have several. */
export interface ChatSummary {
  id: string
  /** The character the chat belongs to: it is listed with their chats, and opens with their greeting. */
  characterId: string
  /** Everyone in the chat, in speaking order. The chat's own character comes first; the others were added to it. */
  members: ChatMember[]
  turnMode: TurnMode
  createdAt: number
  updatedAt: number
  messageCount: number
  /** What is remembered of the chat's oldest messages, once it has grown long. */
  memory?: ChatMemory
  /**
   * Where the story of this chat seems to be heading: a short note written by the model
   * and open to the user, when that option is on (see src/core/prompt/notice.ts).
   */
  story?: string
  /**
   * Where the scene is, as noted after the last reply (see src/core/prompt/place.ts). The
   * character is told to stay there; the user can correct it.
   */
  place?: string
  /** What each character of the chat is wearing, as noted after their last reply: character id -> clothes. */
  outfits?: Record<string, string>
  /** What the user found wrong with replies of this chat, and every reply is now reminded of ("Something's off"). */
  problems?: ReplyProblem[]
  /** Opened by a scene of a story pack: the scenario of the character's own card does not apply here. */
  ownScene?: boolean
  /** Opened from a story pack: what the pack says they know, they know here. The pack may be gone. */
  packId?: string
}

/**
 * The long memory of a chat: its oldest messages, summed up by the model so that they
 * are not lost when they no longer fit in what it can read (see src/core/prompt/memory.ts).
 */
export interface ChatMemory {
  /** The summary. The user can read and change it. */
  summary: string
  /** How many of the chat's first messages it stands for: the model no longer reads those. */
  count: number
}

/** The most characters a chat can hold. */
export const MAX_CHAT_MEMBERS = 4

export interface OpenedChat {
  chat: ChatSummary
  messages: ChatMessage[]
}

/**
 * Where replies come from:
 * - ollama: Ollama on this computer
 * - custom: any server that speaks the OpenAI chat API, at an address the user types
 * - cloud:  one of the online services in CLOUD_PROVIDERS, with the user's own API key
 */
export type ConnectionKind = 'ollama' | 'custom' | 'cloud'

export type CloudProviderId = 'openrouter' | 'nanogpt' | 'anthropic' | 'openai' | 'mistral'

export interface ConnectionSettings {
  kind: ConnectionKind
  /** OpenAI-compatible base URL, e.g. http://127.0.0.1:11434/v1. Not used for `cloud`: the service's own address is. */
  baseUrl: string
  model: string | null
  /** Which online service, when kind is `cloud`. */
  provider?: CloudProviderId
}

/**
 * Which API keys are saved. The keys themselves stay in the main process:
 * the Vue app only ever learns whether one exists.
 */
export interface KeysStatus {
  /** Names of the slots that hold a key. See keySlot() in providers.ts. */
  slots: string[]
  /** False when this computer cannot encrypt keys: they are then kept only until the app quits. */
  persistent: boolean
}

export interface GenerationSettings {
  temperature: number
  maxTokens: number
  /**
   * Read the context size from the model server (see effectiveContextSize).
   * `contextSize` is then only used when the server does not say.
   */
  autoContext: boolean
  /** How many tokens the model can read at once. Older messages are left out beyond it. */
  contextSize: number
  systemPrompt: string
  /** Let thinking models reason before they reply. Off by default: slower, and it eats tokens. */
  thinking: boolean
  /** Follow the instructions a character card brings (its own system prompt), instead of `systemPrompt`. */
  useCardPrompts: boolean
  /** Sum up the oldest messages of a long chat instead of leaving them out. */
  memory: boolean
  /**
   * Keep the scene as it is: the app notes where it takes place and what the character
   * wears after each reply, and tells the character to stay there until the user moves,
   * dressed the same until the story changes it (see src/core/prompt/place.ts).
   */
  keepPlace: boolean
  /**
   * Send a lorebook note also when the chat talks about it without its keywords, as the
   * app's own embedding model reads it (see src/core/prompt/loreMeaning.ts). Only where
   * that model runs, with replies from this computer.
   */
  loreByMeaning: boolean
  /**
   * Bring old moments of a long chat back word for word when the chat comes back to them,
   * as the app's own embedding model reads it (see src/core/prompt/recall.ts). Only where
   * that model runs, with replies from this computer.
   */
  recallByMeaning: boolean
  /**
   * Run the app's small model on this computer even when replies come from elsewhere
   * (another server, an online service), for the three above. It takes the app's own
   * Ollama, downloaded once, unless the user runs one (see src/main/sense.ts). Off by
   * default: someone who chose an online service did not ask for a download.
   */
  meaningAnywhere: boolean
}

export interface AppearanceSettings {
  /** How messages are laid out: speech in manga bubbles, or all as text on a page. */
  chatLayout: ChatLayout
  /**
   * Turn the app's colours towards the main colour of the picture of the character
   * on screen (see src/core/color/accent.ts). Off: the app's own violet, always.
   */
  characterColors: boolean
  /**
   * Show the mood of the character's last reply as a small symbol on its picture
   * (see src/core/mood/detectMood.ts).
   */
  moods: boolean
  /**
   * Read that mood from what the reply means too, with the app's own embedding model,
   * where the telling words are missing (see src/core/mood/senseMood.ts). Only where
   * that model can run; elsewhere this changes nothing.
   */
  moodsByMeaning: boolean
  /**
   * Show the pictures and sounds that messages bring from the web (cards often put some
   * in their greetings). Off: they are left out, and nothing is fetched from those sites.
   */
  webMedia: boolean
  /**
   * Tell what is said apart from the telling: words between quotes take a touch of the
   * character's colour (see formatMessage). Off: one colour for the text, actions in italics.
   */
  styledText: boolean
  /**
   * A few slow, blurred patches of colour behind the chat that follow the mood of the
   * character's last reply (see src/core/mood/ambiance.ts).
   */
  ambiance: boolean
  /**
   * What sits behind the chat: nothing, the picture of the character one is talking to
   * (blurred), or one picture of the user's own, kept as background.webp in the data folder.
   */
  background: ChatBackground
  /** How present the background is, from 0 (barely there) to 100. */
  backgroundStrength: number
  /**
   * When the user last chose their own background (a timestamp), or 0 when they have
   * none. It is part of the picture's address, so a new one shows at once.
   */
  backgroundVersion: number
}

/**
 * `bubbles`: what is said in speech bubbles, the telling outside, the user on the right
 * (see src/renderer/utils/bubbles.ts). `page`: each message as one text, all on the left.
 */
export type ChatLayout = 'bubbles' | 'page'

export type ChatBackground = 'none' | 'character' | 'custom'

/**
 * The app adapts to its user. Beta, and off until the user turns it on: some people do
 * not want an app to learn anything about them. See src/core/prompt/notice.ts.
 */
export interface AdaptSettings {
  /** Note how the user likes to play, as tags, and tell every character about them. */
  learnTastes: boolean
  /** Keep a note per chat of where its story seems to be heading. */
  followStory: boolean
  /** What the user enjoys in a story: short tags, proposed by the model or added by hand. */
  likes: string[]
  /** What they do not enjoy. */
  dislikes: string[]
  /** Tags the user took out: the model never proposes them again. */
  removed: string[]
  /** "Use my tastes" in "Describe your character": new characters are written with the tags in mind. */
  inCards: boolean
}

/** Sent to the UI when the model has read the latest messages of a chat (see AdaptSettings). */
/** Where a chat's scene is and what its characters wear, as just noted after a reply. */
export interface PlaceEvent {
  chatId: string
  /** Null: not known. */
  place: string | null
  /** Character id -> clothes, for those it is known of. */
  outfits: Record<string, string>
}

export interface NoticeEvent {
  chatId: string
  /** The note on where the story is heading, when it was written anew. */
  story?: string
  /** The tags just added to the user's tastes. */
  added: { likes: string[]; dislikes: string[] }
}

// --- Voice: replies read aloud ---------------------------------------------------

/** A service that turns text into speech: ElevenLabs, or a server that speaks OpenAI's speech format. */
export type VoiceService = 'elevenlabs' | 'server'
/** What reads the replies aloud. `off`: nothing does, and nothing is sent anywhere. */
export type VoiceEngine = 'off' | VoiceService

/** A voice that was picked: its id for the service, and its name to show. */
export interface VoiceChoice {
  id: string
  name: string
}

export interface VoiceSettings {
  engine: VoiceEngine
  /** For `server`: its OpenAI-compatible address, e.g. https://api.openai.com/v1 or http://127.0.0.1:8880/v1. */
  baseUrl: string
  /** The speech model of each service. Empty for ElevenLabs: its own default. */
  elevenlabsModel: string
  serverModel: string
  /** The voice of the characters that have none of their own, for each service. */
  elevenlabsVoice: VoiceChoice | null
  serverVoice: VoiceChoice | null
  /** Read each reply aloud as soon as it is written. */
  autoRead: boolean
  /**
   * What is read: everything in the character's voice, only what is said aloud (the text
   * in quotes), or everything with two voices, a narrator telling what is not said.
   */
  read: 'all' | 'speech' | 'narrator'
  /** The voice that tells what is not said, when `read` is `narrator`, for each service. Null: the voice of everyone. */
  elevenlabsNarrator: VoiceChoice | null
  serverNarrator: VoiceChoice | null
}

/** A voice a service offers. */
export interface VoiceInfo {
  id: string
  name: string
  /** A few words on it, when the service gives some: "female · young · American". */
  description?: string
  /** The service has a sample of it that can be played without spending anything. */
  hasSample?: boolean
}

/** What a voice service answers when it is checked. */
export type VoiceStatus =
  | {
      ok: true
      voices: VoiceInfo[]
      /** False when the server has no list of voices: the user types the name of one. */
      listed: boolean
      models: { id: string; name: string }[]
      /** Characters used and allowed this month, when the service says. */
      usage?: { used: number; limit: number }
    }
  | {
      ok: false
      error: string
      /** The service knows the key, but the key may not do what was asked: it is right, and worth keeping. */
      keyKnown?: boolean
    }

/** Asks for a piece of text to be spoken. */
export interface SpeakRequest {
  /** What `voice.cancel` takes. */
  requestId: string
  text: string
  voiceId: string
}

export type SpeakOutcome =
  | { status: 'done'; audio: Uint8Array; mime: string }
  | { status: 'stopped' }
  | { status: 'error'; error: string }

// --- Pictures of the chat --------------------------------------------------------

/**
 * NovelAI's two V4.5 models: `curated`, trained on sorted pictures, the steadier one;
 * `full`, on many more, which knows more styles and is less predictable.
 */
export type PictureModel = 'curated' | 'full'
export type PictureStyle = 'avatar' | 'realistic' | 'anime'

export interface PictureSettings {
  /** What draws the pictures. `off`: nothing does, and nothing is sent anywhere. */
  engine: 'off' | 'comfyui' | 'novelai' | 'openrouter' | 'nanogpt'
  model: PictureModel
  openrouterModel: string
  openrouterStyle: PictureStyle
  nanogptModel: string
  nanogptStyle: PictureStyle
  /** Where the user's own ComfyUI answers. */
  comfyUrl: string
  comfyStyle: PictureStyle
}

/** What the NovelAI account has left to draw with. */
export interface PictureAccount {
  /** The subscription that includes pictures: only the use of the card's picture is paid. */
  opus: boolean
  anlas: number
}

export interface PictureImageModel {
  id: string
  name: string
  /** The service itself lists it as uncensored. */
  uncensored?: boolean
}

export type PictureStatus =
  | { ok: true; engine: 'novelai'; account: PictureAccount }
  | { ok: true; engine: 'comfyui'; /** The graphics card it draws with, when it says. */ device: string | null }
  | { ok: true; engine: 'openrouter' | 'nanogpt'; models: PictureImageModel[]; balanceUsd: number | null }
  | { ok: false; error: string }

/** Price reviewed before drawing; a null amount means the provider bills a variable price. */
export interface PictureQuote {
  selection: string
  withCard: boolean
  /** `none`: drawn by the user's own computer. */
  currency: 'anlas' | 'usd' | 'none'
  amount: number | null
  balance: number | null
  detail: string
}
export type PictureQuoteOutcome = { ok: true; quote: PictureQuote } | { ok: false; error: string }

/** What the chat model proposes to draw. */
export interface PictureDescription {
  status: 'done' | 'stopped' | 'error'
  text: string
  /** The character's card has a picture, which is used to draw them alike (and costs a little more). */
  withCard: boolean
  error?: string
  /** Detect a service, model or style change while preparing a picture. */
  selection?: string
}

export type DrawOutcome =
  | { status: 'done'; message: ChatMessage; /** NovelAI only; null when unavailable. */ account: PictureAccount | null; costUsd?: number }
  | { status: 'error'; error: string }

/** Whether the app looks for a new version of itself (Settings › Data & Privacy). */
export interface UpdateSettings {
  /** Once at launch and every few hours, read the small file that says which version is the latest. */
  check: boolean
}

/**
 * Where the app's own update stands (src/main/updates.ts):
 *   unavailable   the app cannot update itself: while developing, or a Linux install that is not an AppImage
 *   idle          nothing new, or not looked yet (`checkedAt` null)
 *   checking      asking the server
 *   available     a newer version is out, not downloaded: the user decides
 *   downloading   on its way, `percent` from 0 to 100
 *   ready         downloaded: restarting the app installs it
 *   error         a check asked by hand, or a download, went wrong; `version` is the one
 *                 that was on its way, when there was one (the download can be tried again)
 */
export type UpdateStatus =
  | { state: 'unavailable' }
  | { state: 'idle'; checkedAt: number | null }
  | { state: 'checking' }
  | { state: 'available'; version: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string; version: string | null }

export interface Settings {
  onboardingDone: boolean
  /** The guided tour of the chat screen was seen, or skipped. */
  tourDone: boolean
  connection: ConnectionSettings
  generation: GenerationSettings
  appearance: AppearanceSettings
  adapt: AdaptSettings
  voice: VoiceSettings
  picture: PictureSettings
  updates: UpdateSettings
  personas: Persona[]
  /** The persona in use. See activePersona() in defaults.ts. */
  activePersonaId: string
}

/** A partial update: only the given keys change, one level deep. Lists are replaced whole. */
export type SettingsPatch = {
  [K in keyof Settings]?: Settings[K] extends unknown[]
    ? Settings[K]
    : Settings[K] extends object
      ? Partial<Settings[K]>
      : Settings[K]
}

export interface ModelInfo {
  id: string
  /** A friendlier name, when the service gives one. */
  name?: string
  sizeBytes?: number
  /** How many tokens the model can read at once, when the service says. */
  contextLength?: number
  /** The service itself lists it as uncensored. */
  uncensored?: boolean
}

export type ConnectionStatus = { ok: true; models: ModelInfo[] } | { ok: false; error: string }

// --- The model engine on this computer ---------------------------------------------
// "On this computer" replies come from Ollama. Either the user runs one themselves, or
// the app downloads and runs its own (src/main/engine.ts). There is never more than
// one: when the user's answers, the app's own is stopped.

/**
 * Where "on this computer" stands:
 * - yours:       an Ollama the user runs themselves answers, and the app uses it
 * - running:     the app's own is running
 * - stopped:     the app's own is installed; it starts when it is needed
 * - missing:     there is none yet: the app's own has to be downloaded first
 * - unsupported: there is no Ollama for this kind of computer
 */
export type EngineState = 'yours' | 'running' | 'stopped' | 'missing' | 'unsupported'

/**
 * Where reading by meaning stands (the app's own embedding model, src/main/sense.ts):
 * - unsupported: this kind of computer cannot run the model
 * - off:         the setting is off
 * - elsewhere:   replies do not come from this computer, so nothing here runs a model
 * - asleep:      no Ollama runs right now; it wakes with the next reply
 * - preparing:   the model is being asked for the first time
 * - downloading: the model is on its way
 * - ready
 * - failed:      it does not work here, and `problem` says why
 */
export interface SenseStatus {
  state: 'unsupported' | 'off' | 'elsewhere' | 'asleep' | 'preparing' | 'downloading' | 'ready' | 'failed'
  /** From 0 to 1 while downloading. */
  progress: number | null
  problem: string | null
  /** The model's name and size, to say what is downloaded. */
  model: string
  bytes: number
  /** The model's name in Ollama ("embeddinggemma-2:…"), as `ollama list` shows it. */
  id: string
  /** While downloading: the engine that runs it, or the model itself. */
  step: 'engine' | 'model' | null
  /**
   * With replies from elsewhere: about how much it would download to run here (the app's
   * own Ollama when none is there, and the model), in bytes. Null otherwise.
   */
  toFetch: number | null
}

/** The three sizes of chat model the app offers to download. */
export type ModelTier = 'small' | 'medium' | 'large'

/** A PC's graphics card: where a model runs quickly, as far as its own memory goes. */
export interface GraphicsCard {
  name: string
  memoryBytes: number
}

/** One of the app's own chat models, as it is offered on this computer. */
export interface ModelOffer {
  tier: ModelTier
  /** The name Ollama knows it by: what ends up in `connection.model`. */
  id: string
  name: string
  /** The exact model: "E2B", "12B", "26B A4B". */
  variant: string
  /** One line on what to expect of it. */
  blurb: string
  /** About how much is downloaded, and kept on disk. */
  bytes: number
  /** The one the app would pick for this computer. */
  recommended: boolean
  /** Already on this computer. */
  installed: boolean
  /**
   * On a PC: whether the model fits on the graphics card. When it does not, part of it runs
   * on the processor, and replies are slower. Null on a Mac, whose memory is shared.
   */
  fitsGraphics: boolean | null
}

/** A download in progress: the engine itself, or a model. */
export interface EngineJob {
  /** The model that was asked for. Its download may start with the engine's. */
  model: string
  /**
   * - engine:    downloading the app's own Ollama
   * - unpacking: putting it in place
   * - starting:  waiting for it to answer
   * - model:     downloading the model
   * - finishing: the model is checked and written down
   */
  step: 'engine' | 'unpacking' | 'starting' | 'model' | 'finishing'
  /** Of the step under way. Zero when the size is not known yet. */
  doneBytes: number
  totalBytes: number
}

export interface EngineStatus {
  state: EngineState
  /** The version of the Ollama that answers, when one does. */
  version: string | null
  /** The size of the app's own engine, to be downloaded while it is `missing`. */
  engineBytes: number
  /** How much memory this computer has. */
  memoryBytes: number
  /**
   * The graphics card models run on, on a PC: null when none was found (models then run on
   * the processor alone), undefined on a Mac, whose memory is shared and counts as a whole.
   */
  graphics?: GraphicsCard | null
  /** The app's own models this computer can run, smallest first. */
  offers: ModelOffer[]
  /** How many of the app's models are not offered: they need more memory than there is. */
  tooLarge: number
  /** Every model the Ollama in use holds. Empty while none answers. */
  models: ModelInfo[]
  job: EngineJob | null
  /** Why the app's own Ollama could not be started, when it could not. */
  problem: string | null
}

/**
 * Asks for a reply in a chat. The main process saves the messages; the ids are
 * chosen by the UI so it can show them right away and keep the same ones after saving.
 */
/** The ready-made ways to rewrite a reply, and the user's own words ('own'). */
export type RewriteKind = 'shorter' | 'longer' | 'feeling' | 'dialogue' | 'own' | 'fix'

/**
 * What the user finds wrong with a reply, in "Something's off": it speaks for them, it
 * repeats itself, it is out of character, nothing happens, it is too short or too long.
 * See src/core/prompt/problems.ts.
 */
export type ReplyProblem = 'puppets' | 'repeats' | 'character' | 'passive' | 'short' | 'long'

/** How the user wants a reply written again. `note`: their own words, for 'own'. `problem`: what is wrong, for 'fix'. */
export interface Rewrite {
  kind: RewriteKind
  note?: string
  problem?: ReplyProblem
}

export interface GenerateRequest {
  requestId: string
  chatId: string
  /** Id the reply will be saved under. */
  replyId: string
  /** A new message from the user, saved before the reply is generated. */
  userMessage?: { id: string; content: string }
  /** Write another version (a new swipe) of the last reply, instead of a new message. */
  newSwipe?: boolean
  /** Write the rest of the last reply, which was cut short, in that same message. */
  continueReply?: boolean
  /** A stage direction for the new reply. Not for another version of a reply: that one keeps its own. */
  direction?: SceneDirection
  /**
   * With `newSwipe`: the new version rewrites the one on screen as the user asks
   * (shorter, longer, more feeling…) instead of starting over. See src/core/prompt/rewrite.ts.
   */
  rewrite?: Rewrite
  /**
   * Which character of the chat replies. Left out: the chat's own character
   * (or, for a new version, the character who wrote the reply).
   */
  speakerId?: string
}

/** Sent to the UI while a reply is being generated. */
export type ChatEvent =
  | { requestId: string; type: 'text'; delta: string }
  /** The model is reasoning: nothing to show yet, but it is working. */
  | { requestId: string; type: 'thinking' }
  /** Old messages are being summed up before the reply is written. */
  | { requestId: string; type: 'memory' }

/** How a generation ended. */
export interface ChatOutcome {
  status: 'done' | 'stopped' | 'error'
  /** The reply as it was saved, or null when nothing was written. */
  message: ChatMessage | null
  /** What went wrong, when status is 'error'. */
  error?: string
}

// --- Data & privacy ---------------------------------------------------------------

/** What the app keeps on this computer, for Settings > Data & Privacy. */
export interface DataSummary {
  /** The folder everything is in. */
  folder: string
  characters: number
  chats: number
  messages: number
  /** Space taken on disk, in bytes. */
  bytes: number
}

/** What a backup file holds, as written in the file itself. */
export interface BackupInfo {
  /** Name of the file, without its folder. */
  fileName: string
  createdAt: number
  characters: number
  chats: number
  messages: number
}

/**
 * How something the user started ended: done, given up in a file dialog, or failed
 * with a message to show.
 */
export type Attempt<T = null> =
  | { status: 'done'; value: T }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

// --- Writing a character from an idea -------------------------------------------

/**
 * What the user can ask of a character with one click when it is written for them:
 * a tone, an attitude, a kind of story. See src/core/cards/moods.ts.
 */
export type CardMood = 'soft' | 'funny' | 'dark' | 'mysterious' | 'sassy' | 'spicy'

/** A mood and how strongly it is asked for: 1 (a touch of it), 2 (plainly), 3 (all of it). */
export interface MoodPick {
  mood: CardMood
  level: 1 | 2 | 3
}

export interface WriteCharacterRequest {
  /** Text arrives through the chat events under this id, and it is what `chat.cancel` takes. */
  requestId: string
  /** What the user said about the character they have in mind. Empty: the model invents one ("Surprise me"). */
  idea: string
  /** The moods picked next to the idea, a few at most. */
  moods?: MoodPick[]
  /** Write the character with the user's tastes in mind ("Use my tastes"). Only counts while those are learned. */
  useTastes?: boolean
  /** A character the user has: the new one belongs to their story ("Part of Sophie's story"). */
  storyOf?: string
  /** A character the user has whose card layout the new one is written in ("Written like…"). */
  formatOf?: string
  /** How many openings to write, the first message included (1 to 5). Absent: as the idea says, two by default. */
  greetings?: number
}

/**
 * A ready-to-play scenario: a character that comes with the app, shown in the library
 * until the user makes it theirs with "Play" (see src/main/scenarios.ts).
 */
/**
 * A partner: someone who lets the app come with characters they wrote, and gets a page of
 * their own in it (see src/main/authors.ts). Everything but the name is optional.
 */
export interface Author {
  /** Made from the name: what the page's address is built on. */
  id: string
  /** As on their cards (`creator`), which is how their characters are found. */
  name: string
  /** A few words about them, as they want them. */
  about: string
  /** Where to find them: their page, their profile… At most a few, https only. */
  links: { label: string; url: string }[]
  pictureUrl?: string
  /** A wide picture across the top of their page. */
  bannerUrl?: string
  /** The scenarios they wrote, among those the app comes with. */
  scenarioIds: string[]
}

export interface Scenario {
  /** Its file name without the extension. Once played, the user's character has the same id. */
  id: string
  name: string
  tagline: string
  /** What the story starts on, in a sentence or two. May hold {{char}} and {{user}}. */
  pitch: string
  tags: string[]
  /** How many opening messages it has. */
  greetings: number
  pictureUrl?: string
  /** Who wrote it: the scenarios the app comes with are credited to their authors. */
  creator?: CardCreator
}

/** What the advice on a character looks at: the fields of a card, and its lorebook in brief. */
export interface ReviewedCard {
  name: string
  tagline: string
  description: string
  personality: string
  scenario: string
  exampleMessages: string
  firstMessage: string
  alternateGreetings: string[]
  /** How many lorebook notes it has. */
  loreCount: number
  /** The keywords of those notes, to tell the model what is already covered. */
  loreKeys?: string[]
  /** Its tags, for the model to keep those that fit when it suggests tags. */
  tags?: string[]
}

/** A card as the model reads it for a change asked in words ("Change it", see src/core/cards/changeCard.ts). */
export interface ChangedCard {
  name: string
  tagline: string
  description: string
  personality: string
  scenario: string
  exampleMessages: string
  tags: string[]
  firstMessage: string
  alternateGreetings: string[]
  /** Every lorebook note, in the editor's order: the model names them by their place. */
  lore: { keys: string[]; content: string }[]
}

/** Asks the model to change a card the way the user said. */
export interface ChangeCharacterRequest {
  /** As for WriteCharacterRequest. */
  requestId: string
  /** The card as it is in the editor, saved or not. */
  card: ChangedCard
  /** What should be different, in the user's words. */
  change: string
}

/** Asks the model for the one part of a card a piece of advice is about (see src/core/cards/reviewCard.ts). */
export interface ImproveCharacterRequest {
  /** As for WriteCharacterRequest. */
  requestId: string
  /** The card as it is in the editor, saved or not. */
  card: ReviewedCard
  /** Which piece of advice: a TipId. */
  tip: string
}

export interface WriteCharacterOutcome {
  status: 'done' | 'stopped' | 'error'
  /** Everything the model wrote, to be read with readWrittenCard(). */
  text: string
  /** The model ran out of room before the end of the card. */
  cut?: boolean
  error?: string
}
