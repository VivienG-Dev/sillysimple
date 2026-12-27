import type { PictureColor } from '@core/color/accent'
import type { MoodReading } from '@core/mood/senseMood'
import type {
  Attempt,
  Author,
  BackupInfo,
  ChangeCharacterRequest,
  Character,
  CharacterDraft,
  ChatEvent,
  ChatMember,
  ChatMessage,
  ChatOutcome,
  ChatSummary,
  ConnectionSettings,
  ConnectionStatus,
  DataSummary,
  DrawOutcome,
  EngineStatus,
  GenerateRequest,
  ImportResult,
  ImproveCharacterRequest,
  KeysStatus,
  NoticeEvent,
  OpenedChat,
  PackDraft,
  PictureDescription,
  PictureStatus,
  PictureQuote,
  PictureQuoteOutcome,
  PlaceEvent,
  ReplyProblem,
  Scenario,
  SenseStatus,
  Settings,
  SettingsPatch,
  SpeakOutcome,
  SpeakRequest,
  StoryPack,
  TurnMode,
  UpdateStatus,
  VoiceChoice,
  VoiceService,
  VoiceSettings,
  VoiceStatus,
  World,
  WorldDraft,
  WriteCharacterOutcome,
  WriteCharacterRequest,
  WriteNoteRequest,
  WriteSceneRequest,
} from './types'

/**
 * Everything the Vue app can ask the main process to do.
 * The preload script implements it and exposes it as `window.api`.
 * This plays the role that `server/api` routes play in a Nuxt project.
 */
export interface SillyApi {
  platform: string
  /**
   * Tells the window the app's colours: its background (seen while it is resized) and, on
   * Windows, the title bar's colour and the colour of the three buttons drawn on it.
   */
  setWindowColor(colors: { background: string; bar: string; symbols: string }): void

  settings: {
    get(): Promise<Settings>
    update(patch: SettingsPatch): Promise<Settings>
    /**
     * Keeps `webp` (the bytes of a WebP picture) as the user's own chat background, and
     * turns that background on. Returns the settings as they now are.
     */
    setBackground(webp: Uint8Array): Promise<Settings>
    /** Throws the user's own background away. The chat goes back to the character's picture. */
    removeBackground(): Promise<Settings>
  }

  connection: {
    /**
     * Asks the server for its models. Works as both "detect" and "test".
     * `apiKey` tries a key that is not saved yet; without it the saved key is used.
     */
    test(connection: ConnectionSettings, apiKey?: string): Promise<ConnectionStatus>
    /**
     * The context length the saved model runs with, as its server reports it.
     * Null when the server does not say (or the model is not loaded yet).
     */
    contextLength(): Promise<number | null>
  }

  /**
   * "On this computer": the Ollama the replies come from (the user's own when one runs,
   * the app's own otherwise), and the models the app offers to download for it.
   */
  engine: {
    /**
     * Where things stand. `wake` also starts the app's own Ollama when it is installed
     * and no other answers, so that the models it holds can be listed.
     */
    status(wake?: boolean): Promise<EngineStatus>
    /**
     * Downloads a model: the app's own Ollama first when there is none at all, then the
     * model. Progress arrives through `onStatus` meanwhile; `cancel` stops it.
     */
    download(model: string): Promise<Attempt>
    cancel(): void
    /** Removes a model from the disk. */
    remove(model: string): Promise<Attempt>
    /**
     * Says the page is done looking at "on this computer". When replies come from
     * elsewhere, the app's own Ollama, which looking may have started, is stopped.
     */
    rest(): void
    /** Called each time the status changes. Returns a function that stops listening. */
    onStatus(listener: (status: EngineStatus) => void): () => void
  }

  /**
   * The mood of a reply, for the symbol on the character's picture. Read in the main
   * process: the words first, then the meaning, with the app's own embedding model when
   * it is there (src/main/sense.ts).
   */
  mood: {
    /** `userName`: the name the user plays under; what the text says of them is not counted. */
    read(text: string, userName?: string): Promise<MoodReading>
    /** Where reading by meaning stands. Asking gets the model ready when it can be. */
    status(): Promise<SenseStatus>
  }

  /** Replies read aloud. The voice service is called from the main process, where its key is. */
  voice: {
    /**
     * Checks the voice service of `settings` (the saved one, or one being tried in the
     * settings) and returns what it offers. `apiKey`: a key being typed, not saved yet.
     */
    check(settings: VoiceSettings, apiKey?: string): Promise<VoiceStatus>
    /** Has a piece of text spoken with the saved voice service. */
    speak(request: SpeakRequest): Promise<SpeakOutcome>
    /**
     * A voice to listen to before choosing it: the service's own sample when it has one
     * (nothing is spent), a short sentence spoken otherwise. For the service last checked.
     */
    sample(request: { requestId: string; voiceId: string }): Promise<SpeakOutcome>
    cancel(requestId: string): void
  }

  /** Pictures of the chat, drawn by the selected service with the user's own account. */
  pictures: {
    /** What the account has left. `token`: one being typed, not saved yet. Costs nothing. */
    check(token?: string): Promise<PictureStatus>
    /** Current price and budget for the selected image model. Costs nothing. */
    quote(withCard: boolean): Promise<PictureQuoteOutcome>
    /** Has the chat model say what there is to see in a message. `chat.cancel` stops it. */
    describe(request: { requestId: string; chatId: string; messageId: string }): Promise<PictureDescription>
    /** Draws a message from these keywords. This is what spends Anlas. */
    draw(request: { chatId: string; messageId: string; text: string; quote?: PictureQuote }): Promise<DrawOutcome>
    /** Deletes a picture. Returns its message as it is now saved. */
    remove(messageId: string, pictureId: string): Promise<ChatMessage>
    /** Saves a copy where the user chooses. False when cancelled. */
    save(pictureId: string): Promise<boolean>
  }

  /** API keys of online services. They are stored encrypted, and never sent back to the page. */
  keys: {
    status(): Promise<KeysStatus>
    set(slot: string, key: string): Promise<KeysStatus>
    remove(slot: string): Promise<KeysStatus>
  }

  characters: {
    /** Every card in the characters folder. */
    list(): Promise<Character[]>
    /** Copies card files (.png or .json) into the characters folder. */
    import(paths: string[]): Promise<ImportResult>
    /**
     * Writes a new card file. `portrait` is a PNG picture; with one the card is a .png,
     * without one a .json.
     */
    create(draft: CharacterDraft, portrait?: Uint8Array): Promise<Character>
    /** Rewrites what the editor changed in a card file. Everything else in the file is kept. */
    update(id: string, draft: CharacterDraft, portrait?: Uint8Array): Promise<Character>
    /** Saves the editor's changes as a new character, from a copy of this one's card. The original is not touched. */
    copy(id: string, draft: CharacterDraft, portrait?: Uint8Array): Promise<Character>
    /**
     * Has the connected model write a character from an idea. Nothing is saved: the text
     * arrives through `chat.onEvent` while it is written, and is returned whole at the end.
     * `chat.cancel` stops it.
     */
    write(request: WriteCharacterRequest): Promise<WriteCharacterOutcome>
    /**
     * Has the model write the one part of a card a piece of advice is about, so that it
     * fits the rest. Works like `write`: the text arrives through `chat.onEvent` meanwhile.
     */
    improve(request: ImproveCharacterRequest): Promise<WriteCharacterOutcome>
    /**
     * Has the model rewrite the parts of a card that a change asked in words touches
     * ("a woman instead of a man"). Works like `write`: the text arrives through `chat.onEvent`.
     */
    change(request: ChangeCharacterRequest): Promise<WriteCharacterOutcome>
    /** Marks a character as a favourite, or removes the mark. Returns the character as it is now saved. */
    setFavorite(id: string, favorite: boolean): Promise<Character>
    /**
     * Gives a character its own voice for a voice service, or takes it away (null: the
     * voice chosen for everyone). Returns the character as it is now saved.
     */
    setVoice(id: string, service: VoiceService, voice: VoiceChoice | null): Promise<Character>
    /** The main colour of a character's picture. Null without a picture, or for a grey one. */
    color(id: string): Promise<PictureColor | null>
    /**
     * Saves a copy of the character's card where the user chooses, to share it or to use
     * it in another app. The card as it is saved, picture included. False when cancelled.
     */
    export(id: string): Promise<boolean>
    /** Where a dropped or picked file lives on disk. */
    pathForFile(file: File): string
    /** Moves the card file to the system trash and deletes the character's chats. */
    delete(id: string): Promise<void>
  }

  /** Worlds: notes several characters share, written once (see src/main/worlds.ts). */
  worlds: {
    list(): Promise<World[]>
    /** Saves a world, new or not, and who is in it. Returns it as it is now saved. */
    save(draft: WorldDraft): Promise<World>
    /** Moves the world's file to the system trash. The characters who were in it stay, without it. */
    remove(id: string): Promise<void>
    /** Has the model write one note, to be read with readNote(). Works like `characters.write`. */
    writeNote(request: WriteNoteRequest): Promise<WriteCharacterOutcome>
  }

  /** Story packs: several characters, their world and scenes to start from, in one file (see src/main/packs.ts). */
  packs: {
    list(): Promise<StoryPack[]>
    /** Reads a pack file. Nothing is added yet; a pack the user already has comes back as theirs. */
    open(path: string): Promise<StoryPack>
    /** Adds these members of a pack to the user's characters, and the pack to the library. */
    add(id: string, keys: string[]): Promise<StoryPack>
    /** Saves a pack made in the app. `cover`: a PNG picture, null for none, left out when it has not changed. */
    save(draft: PackDraft, cover?: Uint8Array | null): Promise<StoryPack>
    /** Saves the pack as a file where the user chooses. False when cancelled. */
    share(id: string): Promise<boolean>
    /** Takes the pack out of the library. Its characters stay, unless `withCharacters`: they are then deleted as `characters.delete` does. */
    remove(id: string, withCharacters: boolean): Promise<void>
    /** Opens a scene: the chat it opened already when the user wrote in it, unless `fresh`; a new one otherwise. */
    play(id: string, sceneId: string, fresh?: boolean): Promise<{ characterId: string; chatId: string }>
    /** Opens a chat with one member alone, as the pack has them: the last one, or a new one. */
    playAlone(id: string, key: string): Promise<{ characterId: string; chatId: string }>
    /** Has the model write the first message of a scene, to be read with readScene(). Works like `characters.write`. */
    writeScene(request: WriteSceneRequest): Promise<WriteCharacterOutcome>
    /** The main colour of a member's picture. */
    color(id: string, key: string): Promise<PictureColor | null>
  }

  scenarios: {
    /** The ready-to-play scenarios the app comes with. */
    list(): Promise<Scenario[]>
    /**
     * Makes a scenario one of the user's characters, and returns that character. When
     * they already have it, theirs is returned and nothing is copied.
     */
    play(id: string): Promise<Character>
  }

  authors: {
    /** The partners whose characters come with the app, each with a page of their own. */
    list(): Promise<Author[]>
  }

  chats: {
    /** The chats with one character, most recent first. */
    list(characterId: string): Promise<ChatSummary[]>
    open(chatId: string): Promise<ChatMessage[]>
    /** Starts a chat that opens with the character's greeting. */
    /** `packId`: the story pack the chat belongs to, if any. */
    create(characterId: string, packId?: string): Promise<OpenedChat>
    delete(chatId: string): Promise<void>
    /**
     * Changes who takes part in a chat, and who answers the user. `members` is the whole
     * list, the chat's own character first. Returns the chat as it is now saved.
     */
    setScene(chatId: string, scene: { members: ChatMember[]; turnMode: TurnMode }): Promise<ChatSummary>
    /**
     * Replaces what the chat remembers of its oldest messages by `summary`. Null starts the
     * memory over: it is written again from all the messages when it is next needed.
     */
    setMemory(chatId: string, summary: string | null): Promise<ChatSummary>
    /** Replaces the note on where the chat's story is heading by `note`. An empty note removes it. */
    setStory(chatId: string, note: string): Promise<ChatSummary>
    /** Corrects where the chat's scene is. Empty: not known, the next reply says. */
    setPlace(chatId: string, place: string): Promise<ChatSummary>
    /** Corrects what a character of the chat is wearing. Empty: not known, their next reply says. */
    setOutfit(chatId: string, characterId: string, outfit: string): Promise<ChatSummary>
    /** Replaces what the chat's replies are reminded of, after "Something's off". An empty list: nothing any more. */
    setProblems(chatId: string, problems: ReplyProblem[]): Promise<ChatSummary>
  }

  messages: {
    /** Each call returns the message as it is now saved. */
    edit(messageId: string, content: string): Promise<ChatMessage>
    /** Deletes a message and every message after it in the chat. */
    delete(messageId: string): Promise<void>
    /** Shows another version of a reply that has several. */
    selectSwipe(messageId: string, index: number): Promise<ChatMessage>
  }

  /** Settings > Data & Privacy: what the app keeps on this computer, and what can be done with it. */
  data: {
    summary(): Promise<DataSummary>
    /** Shows the data folder in the Finder or the Explorer. */
    openFolder(): Promise<void>
    /** Asks where to save, then writes a backup of the characters, chats and settings. */
    backup(): Promise<Attempt<BackupInfo>>
    /** Asks for a backup file and says what it holds. Nothing changes yet. */
    chooseBackup(): Promise<Attempt<BackupInfo>>
    /**
     * Replaces the characters, chats and settings by those of the backup chosen with
     * `chooseBackup`. The page has to be loaded again afterwards.
     */
    restore(): Promise<Attempt>
    /** Deletes every chat. Characters and settings stay. */
    deleteChats(): Promise<Attempt>
    /** Deletes everything, API keys included: the app is as on its first launch. */
    erase(): Promise<Attempt>
  }

  chat: {
    /** Resolves when generation ends. Text arrives through `onEvent` meanwhile. */
    start(request: GenerateRequest): Promise<ChatOutcome>
    cancel(requestId: string): void
    /** Returns a function that stops listening. */
    onEvent(listener: (event: ChatEvent) => void): () => void
    /**
     * Called when the model has read the latest messages of a chat, in the background,
     * and noted something: tags about the user's tastes, where the story is heading.
     * Only happens with the "adapts to you" options on. Returns a function that stops listening.
     */
    onNotice(listener: (event: NoticeEvent) => void): () => void
    /** Called when the place of a chat's scene was noted again, after a reply. Returns a function that stops listening. */
    onPlace(listener: (event: PlaceEvent) => void): () => void
  }

  /**
   * The app's own updates (src/main/updates.ts). A check happens by itself at launch and
   * every few hours when Settings › Data & Privacy allows it; nothing is downloaded until
   * the user says so.
   */
  updates: {
    status(): Promise<UpdateStatus>
    /** Looks now, whatever the setting says: the user asked. Resolves with where things stand. */
    check(): Promise<UpdateStatus>
    /** Downloads the version that is out. Progress arrives through `onStatus`. */
    download(): void
    /** Quits, installs the downloaded version and opens it again. */
    install(): void
    /** Returns a function that stops listening. */
    onStatus(listener: (status: UpdateStatus) => void): () => void
  }
}
