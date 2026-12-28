import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import type { LlmMessage } from '@core/prompt/buildMessages'
import { withoutComments } from '@core/prompt/comments'
import {
  AVOID,
  PICTURE_LINES,
  PICTURE_DETAIL_TOKENS,
  PICTURE_PROSE_TOKENS,
  PICTURE_REPLY_TOKENS,
  PICTURE_TEMPERATURE,
  picturePrompt,
  pictureRequest,
  readPictureText,
  readPictureAction,
  readPictureDescription,
  openRouterPicturePrompt,
  comfyPicturePrompt,
  animaPicturePrompt,
  tagPicturePrompt,
} from '@core/picture/scenePicture'
import { activePersona } from '@shared/defaults'
import { IPC } from '@shared/ipc'
import { comfyAddress, comfyModel, drawsFromProse, pictureCost, pictureModel, pictureSelection, pictureService, pictureTextMax } from '@shared/providers'
import type { ChatMessage, ChatPicture, DrawOutcome, PictureAccount, PictureDescription, PictureQuote, PictureQuoteOutcome, PictureSettings, PictureStatus, PictureStyle, WriteCharacterOutcome } from '@shared/types'
import { getCharacter, portraitFile } from './characters'
import type { ChatDatabase } from './chatDatabase'
import { comfyReferenceSize, drawComfyPicture, findAnimaFiles, findComfyFiles, readComfyDevice } from './comfyPictures'
import type { KeyStore } from './keyStore'
import { drawNanoGptPicture, listNanoGptModels, planNanoGptImage, readNanoGptBalance } from './nanogptPictures'
import { drawPicture, readAccount, REFERENCE_SIZE } from './novelai'
import { drawOpenRouterPicture, listImageModels, planImage, readImageBudget, type OpenRouterPicturePlan } from './openrouterPictures'
import { getSettings } from './settings'
import { isPictureId, pictureName, PICTURES } from './userData'

// Pictures of the chat, drawn by an online service or the user's ComfyUI when they ask for one:
//   1. describe: the chat model says what there is to see, and the user reads it
//   2. draw: the selected service draws it, from those words and the character's avatar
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
    try {
      const { picture } = await getSettings()
      if (picture.engine === 'off') return { ok: false, error: 'Pictures are turned off in Settings > Pictures.' }
      if (picture.engine === 'comfyui') {
        const address = comfyOf(picture.comfyUrl)
        const [device] = await Promise.all([readComfyDevice(address), findModel(picture, address, true)])
        return { ok: true, engine: 'comfyui', device }
      }
      const service = pictureService(picture.engine)
      const token = String(typed ?? '').trim() || (await keys.get(service.keySlot))
      if (!token) return { ok: false, error: `There is no ${service.name} key yet. Add one in Settings > Pictures.` }
      if (picture.engine === 'openrouter') {
        const [models, balanceUsd] = await Promise.all([listImageModels(), readImageBudget(token)])
        return { ok: true, engine: 'openrouter', models, balanceUsd }
      }
      if (picture.engine === 'nanogpt') {
        const [models, balanceUsd] = await Promise.all([listNanoGptModels(), readNanoGptBalance(token)])
        return { ok: true, engine: 'nanogpt', models, balanceUsd }
      }
      return { ok: true, engine: 'novelai', account: await readAccount(token) }
    } catch (error) {
      return { ok: false, error: words(error) }
    }
  })

  ipcMain.handle(IPC.picturesQuote, async (_event, withCard: boolean): Promise<PictureQuoteOutcome> => {
    try {
      const { picture } = await getSettings()
      if (picture.engine === 'off') throw new Error('Pictures are turned off in Settings > Pictures.')
      const common = { selection: pictureSelection(picture), withCard: Boolean(withCard) }
      if (picture.engine === 'comfyui') {
        // Nothing to pay, but better known now than after pressing Draw: does it answer, with the model?
        await findModel(picture, comfyOf(picture.comfyUrl), common.withCard)
        return { ok: true, quote: { ...common, currency: 'none', amount: 0, balance: null, detail: comfyModel(picture).name } }
      }
      const service = pictureService(picture.engine)
      const token = await keys.get(service.keySlot)
      if (!token) throw new Error(`There is no ${service.name} key yet. Add one in Settings > Pictures.`)
      if (picture.engine === 'openrouter') {
        const [plan, balance] = await Promise.all([planImage(picture.openrouterModel, common.withCard), readImageBudget(token)])
        return { ok: true, quote: { ...common, currency: 'usd', amount: plan.costUsd, balance, detail: plan.detail } }
      }
      if (picture.engine === 'nanogpt') {
        const [plan, balance] = await Promise.all([planNanoGptImage(picture.nanogptModel, common.withCard), readNanoGptBalance(token)])
        return { ok: true, quote: { ...common, currency: 'usd', amount: plan.costUsd, balance, detail: plan.detail } }
      }
      const account = await readAccount(token)
      return { ok: true, quote: { ...common, currency: 'anlas', amount: pictureCost(account, common.withCard), balance: account.anlas, detail: account.opus ? 'Opus plan' : 'NovelAI' } }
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
    const settings = await getSettings()
    const persona = activePersona(settings)
    const selection = pictureSelection(settings.picture)
    const prose = drawsFromProse(settings.picture)
    const local = settings.picture.engine === 'comfyui'
    const detailed = local && prose
    const action = local && !prose
    const names = new Map<string, string>()
    for (const { characterId } of chat.members) names.set(characterId, (await getCharacter(characterId))?.name ?? '')
    const nameOf = (message: ChatMessage): string =>
      message.role === 'user' ? (message.author ?? persona.name) : names.get(message.characterId ?? chat.characterId) || message.author || character.name

    const written = await ask(event, String(request.requestId), {
      messages: pictureRequest({
        name: character.name,
        description: character.description,
        // Anima is also told who it draws, starting with 1girl or 1boy: the avatar alone does not always say.
        withCard: withCard && !action,
        prose,
        detailed,
        action,
        // Noted after the latest reply: an older message may have been somewhere else, dressed otherwise.
        outfit: last ? chat.outfits?.[character.id] : null,
        place: last ? chat.place : null,
        lines: history.slice(-PICTURE_LINES).map((message) => ({ name: nameOf(message), content: seen(message.content) })),
      }),
      maxTokens: detailed ? PICTURE_DETAIL_TOKENS : prose || action ? PICTURE_PROSE_TOKENS : PICTURE_REPLY_TOKENS,
      temperature: PICTURE_TEMPERATURE,
      what: 'what to draw',
    })
    const text = prose
      ? readPictureDescription(written.text, withCard, pictureTextMax(settings.picture.engine))
      : action ? readPictureAction(written.text, character.name) : readPictureText(written.text, character.name, withCard)
    if (written.status === 'done' && !text) {
      return { status: 'error', text: '', withCard, selection, error: 'The model did not manage to say what to draw. Try again, or write it yourself.' }
    }
    if (written.status === 'done' && written.cut) {
      return { status: 'error', text, withCard, selection, error: 'The description was cut short. Review it or use Describe again before drawing.' }
    }
    return { status: written.status, text, withCard, selection, ...(written.error && { error: written.error }) }
  })

  ipcMain.handle(IPC.picturesDraw, async (_event, request: { chatId: string; messageId: string; text: string; quote?: PictureQuote }): Promise<DrawOutcome> => {
    const fail = (error: string): DrawOutcome => ({ status: 'error', error })
    if (drawing) return fail('A picture is already being drawn.')
    const written = String(request.text ?? '').trim()
    if (!written) return fail('Say what to draw first.')

    drawing = true
    const startedAt = Date.now()
    try {
      const { picture: settings } = await getSettings()
      if (settings.engine === 'off') return fail('Pictures are turned off in Settings > Pictures.')
      const text = written.slice(0, pictureTextMax(settings.engine))
      const service = pictureService(settings.engine)
      if (request.quote && request.quote.selection !== pictureSelection(settings)) return fail('The image settings changed. Close Draw and open it again to review the new description and price.')
      const token = settings.engine === 'comfyui' ? '' : ((await keys.get(service.keySlot)) ?? '')
      if (!token && settings.engine !== 'comfyui') return fail(`There is no ${service.name} key yet. Add one in Settings > Pictures.`)

      const { character } = await momentOf(String(request.chatId), String(request.messageId))
      const card = await portraitFile(character.id)
      if (request.quote && request.quote.withCard !== Boolean(card)) return fail('The avatar changed. Close Draw and open it again to review the new price.')
      let bytes: Buffer
      let left: PictureAccount | null = null
      let costUsd: number | undefined
      if (settings.engine === 'comfyui') {
        const reference = card ? comfyReference(card) : undefined
        const prompt = settings.comfyStyle === 'anime' ? animaPicturePrompt(text) : comfyPicturePrompt(text, Boolean(reference), settings.comfyStyle)
        bytes = await drawComfyPicture(comfyOf(settings.comfyUrl), { model: comfyModel(settings).key, prompt, ...(reference && { reference }) })
      } else if (settings.engine === 'openrouter') {
        if (!request.quote || request.quote.currency !== 'usd') return fail('Review the OpenRouter price before drawing. Close Draw and open it again.')
        const [plan, balance] = await Promise.all([planImage(settings.openrouterModel, Boolean(card)), readImageBudget(token)])
        if (request.quote.amount !== null && (plan.costUsd === null || plan.costUsd > request.quote.amount + 0.000001)) return fail('The image price changed. Close Draw and open it again to review the new price.')
        if (balance !== null && (balance <= 0 || (plan.costUsd !== null && balance < plan.costUsd))) return fail('Not enough OpenRouter credits or key budget. Check your OpenRouter account.')
        const reference = card ? openRouterReference(card, plan) : undefined
        const result = await drawOpenRouterPicture(token, { plan, prompt: servicePrompt(settings, text, Boolean(reference), settings.openrouterStyle), ...(reference && { reference }) })
        bytes = result.image
        costUsd = result.costUsd
      } else if (settings.engine === 'nanogpt') {
        if (!request.quote || request.quote.currency !== 'usd') return fail('Review the NanoGPT price before drawing. Close Draw and open it again.')
        const [plan, balance] = await Promise.all([planNanoGptImage(settings.nanogptModel, Boolean(card)), readNanoGptBalance(token)])
        if (request.quote.amount !== null && (plan.costUsd === null || plan.costUsd > request.quote.amount + 0.000001)) return fail('The image price changed. Close Draw and open it again to review the new price.')
        if (balance <= 0 || (plan.costUsd !== null && balance < plan.costUsd)) return fail('There is not enough left on your NanoGPT account for this picture.')
        const reference = card ? nanoGptReference(card) : undefined
        const result = await drawNanoGptPicture(token, { plan, prompt: servicePrompt(settings, text, Boolean(reference), settings.nanogptStyle), ...(reference && { reference }) })
        bytes = result.image
        costUsd = result.costUsd
      } else {
        const reference = card ? framed(card) : undefined
        const account = await readAccount(token)
        const cost = pictureCost(account, reference !== undefined)
        if (request.quote && (request.quote.currency !== 'anlas' || (request.quote.amount !== null && cost > request.quote.amount))) return fail('The image price changed. Close Draw and open it again to review the new price.')
        if (account.anlas < cost) return fail(`This picture costs ${cost} Anlas and you have ${account.anlas} left.`)
        bytes = await drawPicture(token, { model: settings.model, prompt: picturePrompt(text), avoid: AVOID, seed: Math.floor(Math.random() * 2 ** 32), ...(reference && { reference }) })
        left = await readAccount(token).catch(() => null)
      }
      const decoded = nativeImage.createFromBuffer(bytes)
      if (decoded.isEmpty()) return fail(`${service.name} answered with something that is not a picture.`)

      const message = await keep(String(request.messageId), text, decoded.toJPEG(JPEG_QUALITY), { engine: settings.engine, model: pictureModel(settings), ...(costUsd !== undefined && { costUsd }) })
      if (!message) return fail('This message was deleted while its picture was being drawn.')
      console.log(`[picture] ${service.name}: done, ${card ? 'with the card' : 'without a card picture'}, ${Date.now() - startedAt} ms${costUsd !== undefined ? `, $${costUsd}` : ''}`)
      return { status: 'done', message, account: left, ...(costUsd !== undefined && { costUsd }) }
    } catch (error) {
      console.warn('[picture] not drawn:', words(error))
      return fail(words(error))
    } finally {
      drawing = false
    }
  })

  /** Saves a picture with its message. Null when the message is gone. */
  async function keep(messageId: string, text: string, jpeg: Buffer, source: Pick<ChatPicture, 'engine' | 'model' | 'costUsd'>): Promise<ChatMessage | null> {
    const picture: ChatPicture = { id: crypto.randomUUID(), text, createdAt: Date.now(), ...source }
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

/** A clean reference, preserving its aspect ratio and stripping card metadata. */
function openRouterReference(file: string, plan: OpenRouterPicturePlan): Buffer {
  const picture = nativeImage.createFromPath(file)
  if (picture.isEmpty()) throw new Error("The character's avatar could not be read. Replace it on their card and try again.")
  const size = picture.getSize()
  const scale = Math.max(Math.min(1, 1536 / Math.max(size.width, size.height)), plan.minReferenceEdge / Math.min(size.width, size.height))
  const width = Math.max(1, Math.ceil(size.width * scale))
  const height = Math.max(1, Math.ceil(size.height * scale))
  if (width * height > Math.min(plan.maxReferencePixels ?? 16_777_216, 16_777_216)) throw new Error('The avatar proportions do not fit this model. Use a less narrow avatar or another image model.')
  const png = picture.resize({ width, height, quality: 'best' }).toPNG()
  if (png.length > 10 * 1024 * 1024) throw new Error('The avatar is too large to send. Use a smaller picture on the card.')
  return png
}

/** The same for NanoGPT, which takes 4 MB at most once written in base64: a JPEG when the PNG is heavier. */
function nanoGptReference(file: string): { bytes: Buffer; mime: string } {
  const picture = nativeImage.createFromPath(file)
  if (picture.isEmpty()) throw new Error("The character's avatar could not be read. Replace it on their card and try again.")
  const size = picture.getSize()
  const scale = Math.min(1, 1024 / Math.max(size.width, size.height))
  const small = picture.resize({ width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)), quality: 'best' })
  const png = small.toPNG()
  return png.length <= 2_900_000 ? { bytes: png, mime: 'image/png' } : { bytes: small.toJPEG(JPEG_QUALITY), mime: 'image/jpeg' }
}

/** Sentences or keywords, as the model of the service was trained on. */
function servicePrompt(settings: PictureSettings, text: string, withCard: boolean, style: PictureStyle): string {
  return drawsFromProse(settings) ? openRouterPicturePrompt(text, withCard, style) : tagPicturePrompt(text, style)
}

function comfyOf(typed: string): string {
  const address = comfyAddress(typed)
  if (!address) throw new Error('The address of ComfyUI is not valid. Check it in Settings > Pictures.')
  return address
}

/** Makes sure ComfyUI has what the rendering in use needs. */
async function findModel(settings: PictureSettings, address: string, withCard: boolean): Promise<void> {
  if (comfyModel(settings).key === 'anima') await findAnimaFiles(address, withCard)
  else await findComfyFiles(address)
}

/** The avatar for ComfyUI: only its pixels, in its own shape. The picture that Qwen makes of it has the same. */
function comfyReference(file: string): Buffer {
  const picture = nativeImage.createFromPath(file)
  if (picture.isEmpty()) throw new Error("The character's avatar could not be read. Replace it on their card and try again.")
  return picture.resize({ ...comfyReferenceSize(picture.getSize()), quality: 'best' }).toPNG()
}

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
