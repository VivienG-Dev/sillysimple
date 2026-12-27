import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import type { LlmMessage } from '@core/prompt/buildMessages'
import { withoutComments } from '@core/prompt/comments'
import {
  AVOID,
  PICTURE_LINES,
  PICTURE_REPLY_TOKENS,
  PICTURE_TEMPERATURE,
  PICTURE_TEXT_MAX,
  picturePrompt,
  pictureRequest,
  readPictureText,
} from '@core/picture/scenePicture'
import { activePersona } from '@shared/defaults'
import { IPC } from '@shared/ipc'
import { NOVELAI, pictureCost } from '@shared/providers'
import type { ChatMessage, ChatPicture, DrawOutcome, PictureDescription, PictureStatus, WriteCharacterOutcome } from '@shared/types'
import { getCharacter, portraitFile } from './characters'
import type { ChatDatabase } from './chatDatabase'
import type { KeyStore } from './keyStore'
import { drawPicture, readAccount, REFERENCE_SIZE } from './novelai'
import { getSettings } from './settings'
import { isPictureId, pictureName, PICTURES } from './userData'

// Pictures of the chat, drawn by an online service when the user asks for one:
//   1. describe: the chat model says what there is to see, and the user reads it
//   2. draw: NovelAI draws it, from those words and the picture of the character's card
// A picture belongs to a message. Its file is in the `pictures` folder of the app's data.

const JPEG_QUALITY = 92

export interface Pictures {
  /** A picture is being drawn: the data must not be replaced meanwhile. */
  busy(): boolean
  /** Removes the files of pictures whose message is gone. */
  tidy(): Promise<void>
}

export function registerPictures(
  db: ChatDatabase,
  keys: KeyStore,
  dataFolder: string,
  /** Has the connected model write something (see writeCard in ipc.ts). */
  ask: (
    event: Electron.IpcMainInvokeEvent,
    requestId: string,
    job: { messages: LlmMessage[]; maxTokens: number; temperature: number; what: string },
  ) => Promise<WriteCharacterOutcome>,
): Pictures {
  const folder = join(dataFolder, PICTURES)
  const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
  let drawing = false

  /** The message, its chat and who wrote it. */
  async function momentOf(chatId: string, messageId: string) {
    const chat = db.getChat(chatId)
    const history = chat ? db.getMessages(chat.id) : []
    const index = history.findIndex((message) => message.id === messageId)
    const message = history[index]
    if (!chat || !message || message.role !== 'assistant') throw new Error('This message no longer exists.')
    const character = await getCharacter(message.characterId ?? chat.characterId)
    if (!character) throw new Error("This character's card is not in the library any more.")
    return { chat, history: history.slice(0, index + 1), last: index === history.length - 1, character }
  }

  ipcMain.handle(IPC.picturesCheck, async (_event, typed?: string): Promise<PictureStatus> => {
    const token = String(typed ?? '').trim() || (await keys.get(NOVELAI.keySlot))
    if (!token) return { ok: false, error: 'There is no NovelAI token yet. Add one in Settings > Pictures.' }
    try {
      return { ok: true, account: await readAccount(token) }
    } catch (error) {
      return { ok: false, error: words(error) }
    }
  })

  ipcMain.handle(IPC.picturesDescribe, async (event, request: { requestId: string; chatId: string; messageId: string }): Promise<PictureDescription> => {
    let moment: Awaited<ReturnType<typeof momentOf>>
    try {
      moment = await momentOf(String(request.chatId), String(request.messageId))
    } catch (error) {
      return { status: 'error', text: '', withCard: false, error: words(error) }
    }
    const { chat, history, last, character } = moment
    const withCard = (await portraitFile(character.id)) !== null
    const persona = activePersona(await getSettings())
    const names = new Map<string, string>()
    for (const { characterId } of chat.members) names.set(characterId, (await getCharacter(characterId))?.name ?? '')
    const nameOf = (message: ChatMessage): string =>
      message.role === 'user' ? (message.author ?? persona.name) : names.get(message.characterId ?? chat.characterId) || message.author || character.name

    const written = await ask(event, String(request.requestId), {
      messages: pictureRequest({
        name: character.name,
        description: character.description,
        withCard,
        // Noted after the latest reply: an older message may have been somewhere else, dressed otherwise.
        outfit: last ? chat.outfits?.[character.id] : null,
        place: last ? chat.place : null,
        lines: history.slice(-PICTURE_LINES).map((message) => ({ name: nameOf(message), content: seen(message.content) })),
      }),
      maxTokens: PICTURE_REPLY_TOKENS,
      temperature: PICTURE_TEMPERATURE,
      what: 'what to draw',
    })
    const text = readPictureText(written.text, character.name, withCard)
    if (written.status === 'done' && !text) {
      return { status: 'error', text: '', withCard, error: 'The model did not manage to say what to draw. Try again, or write it yourself.' }
    }
    if (written.status === 'done' && written.cut) {
      return { status: 'error', text, withCard, error: 'The description was cut short. Review it or use Describe again before drawing.' }
    }
    return { status: written.status, text, withCard, ...(written.error && { error: written.error }) }
  })

  ipcMain.handle(IPC.picturesDraw, async (_event, request: { chatId: string; messageId: string; text: string }): Promise<DrawOutcome> => {
    const fail = (error: string): DrawOutcome => ({ status: 'error', error })
    if (drawing) return fail('A picture is already being drawn.')
    const text = String(request.text ?? '').trim().slice(0, PICTURE_TEXT_MAX)
    if (!text) return fail('Say what to draw first.')

    drawing = true
    const startedAt = Date.now()
    try {
      const { picture: settings } = await getSettings()
      if (settings.engine !== 'novelai') return fail('Pictures are turned off in Settings > Pictures.')
      const token = await keys.get(NOVELAI.keySlot)
      if (!token) return fail('There is no NovelAI token yet. Add one in Settings > Pictures.')

      const { character } = await momentOf(String(request.chatId), String(request.messageId))
      const card = await portraitFile(character.id)
      const reference = card ? framed(card) : undefined

      // Looked at just before, so that nothing is spent without the user having enough of it.
      const account = await readAccount(token)
      const cost = pictureCost(account, reference !== undefined)
      if (account.anlas < cost) return fail(`This picture costs ${cost} Anlas and you have ${account.anlas} left.`)

      const png = await drawPicture(token, {
        model: settings.model,
        prompt: picturePrompt(text),
        avoid: AVOID,
        seed: Math.floor(Math.random() * 2 ** 32),
        ...(reference && { reference }),
      })
      const decoded = nativeImage.createFromBuffer(png)
      if (decoded.isEmpty()) return fail('NovelAI answered with something that is not a picture.')

      const message = await keep(String(request.messageId), text, decoded.toJPEG(JPEG_QUALITY))
      if (!message) return fail('This message was deleted while its picture was being drawn.')
      const left = await readAccount(token).catch(() => null)
      console.log(`[picture] NovelAI ${settings.model}: done, ${reference ? 'with the card' : 'without a card picture'}, ${Date.now() - startedAt} ms${left ? `, ${account.anlas - left.anlas} Anlas spent` : ''}`)
      return { status: 'done', message, account: left }
    } catch (error) {
      console.warn('[picture] not drawn:', words(error))
      return fail(words(error))
    } finally {
      drawing = false
    }
  })

  /** Saves a picture with its message. Null when the message is gone. */
  async function keep(messageId: string, text: string, jpeg: Buffer): Promise<ChatMessage | null> {
    const picture: ChatPicture = { id: crypto.randomUUID(), text, createdAt: Date.now() }
    const file = join(folder, pictureName(picture.id))
    await mkdir(folder, { recursive: true })
    await writeFile(`${file}.part`, jpeg)
    // On record before it has its name: tidy() can then never take it for a leftover.
    const message = db.addPicture(messageId, picture)
    if (message) await rename(`${file}.part`, file)
    else await rm(`${file}.part`, { force: true })
    return message
  }

  ipcMain.handle(IPC.picturesRemove, async (_event, messageId: string, pictureId: string): Promise<ChatMessage> => {
    const message = db.removePicture(String(messageId), String(pictureId))
    if (!message) throw new Error('This message no longer exists.')
    await tidy()
    return message
  })

  ipcMain.handle(IPC.picturesSave, async (event, pictureId: string): Promise<boolean> => {
    const id = String(pictureId)
    if (!isPictureId(id)) throw new Error('This picture no longer exists.')
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Save the picture',
      defaultPath: join(app.getPath('downloads'), 'SillySimple picture.jpg'),
      filters: [{ name: 'Picture', extensions: ['jpg'] }],
    }
    const chosen = await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options))
    if (chosen.canceled || !chosen.filePath) return false
    await copyFile(join(folder, pictureName(id)), chosen.filePath)
    return true
  })

  async function tidy(): Promise<void> {
    if (drawing) return // Done again after the next thing deleted, or at the next launch.
    const files = await readdir(folder).catch(() => [])
    if (files.length === 0) return
    const kept = new Set(db.pictureIds().map(pictureName))
    for (const file of files) if (/\.jpg(\.part)?$/.test(file) && !kept.has(file)) await rm(join(folder, file), { force: true })
  }

  void tidy().catch(() => {})
  return { busy: () => drawing, tidy: () => tidy().catch((error) => console.warn('[picture] could not tidy up:', words(error))) }
}

/** A message without what is not part of the story: notes to the model, addresses of pictures. */
const seen = (content: string): string => withoutComments(content).replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim()

/** The picture of a card, whole, as large as it can be in the black frame NovelAI reads. Only pixels: not the card in the file. */
function framed(file: string): Buffer {
  const picture = nativeImage.createFromPath(file)
  if (picture.isEmpty()) throw new Error("The character's avatar could not be read. Replace it on their card and try again.")
  const { width, height } = REFERENCE_SIZE
  const size = picture.getSize()
  const scale = Math.min(width / size.width, height / size.height)
  const inner = { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }
  const pixels = picture.resize({ ...inner, quality: 'best' }).toBitmap()

  const frame = Buffer.alloc(width * height * 4)
  for (let at = 3; at < frame.length; at += 4) frame[at] = 255
  const left = (width - inner.width) >> 1
  const top = (height - inner.height) >> 1
  for (let y = 0; y < inner.height; y++) {
    pixels.copy(frame, ((y + top) * width + left) * 4, y * inner.width * 4, (y + 1) * inner.width * 4)
  }
  for (let at = 3; at < frame.length; at += 4) frame[at] = 255 // A see-through card is on black too.
  return nativeImage.createFromBitmap(frame, { width, height }).toPNG()
}
