import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ipcMain, nativeImage } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { IPC } from '@shared/ipc'
import { drawsFromProse, pictureSelection } from '@shared/providers'
import { openChatDatabase, type ChatDatabase } from './chatDatabase'
import { portraitFile } from './characters'
import type { KeyStore } from './keyStore'
import { drawPicture, readAccount } from './novelai'
import { registerPictures, type Pictures } from './pictures'
import { getSettings } from './settings'
import { drawComfyPicture, findAnimaFiles, findComfyFiles, readComfyDevice } from './comfyPictures'
import { drawNanoGptPicture, planNanoGptImage, readNanoGptBalance } from './nanogptPictures'
import { drawOpenRouterPicture, listImageModels, planImage, readImageBudget } from './openrouterPictures'

vi.mock('electron', () => ({
  app: {},
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: vi.fn() },
  nativeImage: { createFromPath: vi.fn(), createFromBuffer: vi.fn() },
}))
vi.mock('./characters', () => ({
  getCharacter: vi.fn(async () => ({ id: 'mina', name: 'Mina', description: 'Red hair, green eyes, a white dress.' })),
  portraitFile: vi.fn(),
}))
vi.mock('./settings', () => ({
  getSettings: vi.fn(),
}))
vi.mock('./comfyPictures', async (original) => ({ ...(await original<typeof import('./comfyPictures')>()), drawComfyPicture: vi.fn(), findAnimaFiles: vi.fn(), findComfyFiles: vi.fn(), readComfyDevice: vi.fn() }))
vi.mock('./nanogptPictures', () => ({ drawNanoGptPicture: vi.fn(), listNanoGptModels: vi.fn(), planNanoGptImage: vi.fn(), readNanoGptBalance: vi.fn() }))
vi.mock('./openrouterPictures', () => ({ drawOpenRouterPicture: vi.fn(), listImageModels: vi.fn(), planImage: vi.fn(), readImageBudget: vi.fn() }))
vi.mock('./novelai', () => ({
  drawPicture: vi.fn(),
  readAccount: vi.fn(),
  REFERENCE_SIZE: { width: 1024, height: 1536 },
}))

describe('pictures of a chat with an avatar', () => {
  let db: ChatDatabase
  let folder: string
  let pictures: Pictures
  let chatId: string
  const event = {} as Electron.IpcMainInvokeEvent
  const ask = vi.fn<Parameters<typeof registerPictures>[3]>()
  const keys: KeyStore = { get: vi.fn(async () => 'test-token'), set: vi.fn(), remove: vi.fn(), status: vi.fn(), clear: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSettings).mockResolvedValue({ ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, engine: 'novelai' } })
    vi.mocked(nativeImage.createFromPath).mockReturnValue({ isEmpty: () => true } as Electron.NativeImage)
    folder = mkdtempSync(join(tmpdir(), 'silly-pictures-'))
    db = openChatDatabase(':memory:')
    chatId = db.createChat('mina', { id: 'reply', role: 'assistant', content: '*She puts on a blue coat and walks into the snow.*', createdAt: 1 }).id
    vi.mocked(portraitFile).mockResolvedValue('/avatar.png')
    // Include an unwanted WHO line to check that the IPC path respects the avatar too.
    ask.mockResolvedValue({ status: 'done', text: 'WHO: 1girl, red hair, green eyes\nCLOTHES: blue coat\nSCENE: walking, snow' })
    pictures = registerPictures(db, keys, folder, ask)
  })

  afterEach(async () => {
    await pictures.tidy()
    db.close()
    rmSync(folder, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  function handler(channel: string) {
    const registered = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)
    if (!registered) throw new Error(`Missing handler: ${channel}`)
    return registered[1]
  }

  it.each([true, false])('uses the avatar when present and the description otherwise (avatar: %s)', async (withCard) => {
    vi.mocked(portraitFile).mockResolvedValue(withCard ? '/avatar.png' : null)
    const result = await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    expect(result).toMatchObject({ status: 'done', withCard, text: withCard ? 'blue coat, walking, snow' : '1girl, red hair, green eyes, blue coat, walking, snow' })
    const messages = ask.mock.calls[0]![2].messages
    expect(messages[1]!.content.includes('Red hair, green eyes, a white dress.')).toBe(!withCard)
    expect(messages[1]!.content).toContain('puts on a blue coat')
  })

  it('does not silently generate without the avatar when its image cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await handler(IPC.picturesDraw)(event, { chatId, messageId: 'reply', text: 'blue coat, walking, snow' })
    expect(result).toMatchObject({ status: 'error', error: expect.stringContaining('avatar could not be read') })
    expect(readAccount).not.toHaveBeenCalled()
    expect(drawPicture).not.toHaveBeenCalled()
    expect(pictures.busy()).toBe(false)
  })

  it('includes noted clothes and place for the latest message', async () => {
    db.setPlace(chatId, { now: 'the forest', before: 'the kitchen', messageId: 'reply' })
    db.setOutfit(chatId, 'mina', { now: 'a blue coat', before: 'a white dress', messageId: 'reply' })
    await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    const prompt = ask.mock.calls[0]![2].messages[1]!.content
    expect(prompt).toContain('Last noted place: the forest')
    expect(prompt).toContain('Mina was last noted wearing: a blue coat')
  })

  it('does not use later messages or present-day notes when drawing an older reply', async () => {
    db.addMessage(chatId, { id: 'later', role: 'assistant', content: '*She changes into a gold dress at the palace.*', createdAt: 2 })
    db.setPlace(chatId, { now: 'the palace', before: 'the forest', messageId: 'later' })
    db.setOutfit(chatId, 'mina', { now: 'a gold dress', before: 'a blue coat', messageId: 'later' })
    await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    const prompt = ask.mock.calls[0]![2].messages[1]!.content
    expect(prompt).toContain('MESSAGE TO ILLUSTRATE:\nMina: *She puts on a blue coat')
    expect(prompt).not.toMatch(/palace|gold dress|Last noted/)
  })

  it('leaves hidden comments and embedded image links out of the story', async () => {
    db.addMessage(chatId, { id: 'illustrate', role: 'assistant', content: '<!-- secret note -->*She sits.* ![old picture](https://example.com/old.png)', createdAt: 2 })
    await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'illustrate', requestId: 'describe' })
    const prompt = ask.mock.calls[0]![2].messages[1]!.content
    expect(prompt).toContain('MESSAGE TO ILLUSTRATE:\nMina: *She sits.*')
    expect(prompt).not.toMatch(/secret note|example.com|old picture/)
  })

  it('warns when the model hit its response limit instead of treating a partial scene as complete', async () => {
    ask.mockResolvedValue({ status: 'done', text: 'CLOTHES: blue coat\nSCENE: walking, snow', cut: true })
    const result = await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    expect(result).toMatchObject({ status: 'error', withCard: true, text: 'blue coat, walking, snow', error: expect.stringContaining('cut short') })
    expect(drawPicture).not.toHaveBeenCalled()
  })

  it('asks for a new description when the model only wrote clothes', async () => {
    ask.mockResolvedValue({ status: 'done', text: 'CLOTHES: blue coat' })
    const result = await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    expect(result).toMatchObject({ status: 'error', text: '', withCard: true })
  })

  function useOpenRouter() {
    const settings = { ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, engine: 'openrouter' as const, openrouterStyle: 'realistic' as const } }
    vi.mocked(getSettings).mockResolvedValue(settings)
    vi.mocked(readImageBudget).mockResolvedValue(1)
    vi.mocked(planImage).mockResolvedValue({ model: settings.picture.openrouterModel, provider: 'seed', costUsd: 0.04, detail: 'Seed', parameters: {}, minReferenceEdge: 1, maxReferencePixels: null })
    return { selection: pictureSelection(settings.picture), currency: 'usd' as const, amount: 0.04, balance: 1, withCard: true, detail: 'Seed' }
  }

  it('connects to OpenRouter and uses only its image key', async () => {
    useOpenRouter()
    vi.mocked(listImageModels).mockResolvedValue([{ id: 'vendor/image', name: 'Image' }])
    expect(await handler(IPC.picturesCheck)(event)).toMatchObject({ ok: true, engine: 'openrouter', balanceUsd: 1, models: [{ id: 'vendor/image' }] })
    expect(keys.get).toHaveBeenLastCalledWith('picture:openrouter')
    expect(readAccount).not.toHaveBeenCalled()
  })

  it('quotes the selected model and prepares prose without sending the avatar to the chat model', async () => {
    const quote = useOpenRouter()
    expect(await handler(IPC.picturesQuote)(event, true)).toEqual({ ok: true, quote })
    ask.mockResolvedValue({ status: 'done', text: 'WHO: Red hair.\nCLOTHES: A blue coat.\nSCENE: She sits beside the window.' })
    const result = await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    expect(result).toMatchObject({ text: 'A blue coat. She sits beside the window.', selection: quote.selection, withCard: true })
    expect(ask.mock.calls[0]![2].messages[0]!.content).toContain('concise natural English')
    expect(JSON.stringify(ask.mock.calls[0])).not.toContain('base64')
  })

  it('requires a current price preview and refuses stale settings or increased costs before spending', async () => {
    const quote = useOpenRouter()
    const draw = handler(IPC.picturesDraw)
    const request = { chatId, messageId: 'reply', text: 'She sits beside a window.' }
    expect(await draw(event, request)).toMatchObject({ status: 'error', error: expect.stringContaining('price before drawing') })
    expect(await draw(event, { ...request, quote: { ...quote, selection: 'old-model' } })).toMatchObject({ status: 'error', error: expect.stringContaining('settings changed') })
    expect(await draw(event, { ...request, quote: { ...quote, amount: 0.01 } })).toMatchObject({ status: 'error', error: expect.stringContaining('price changed') })
    vi.mocked(readImageBudget).mockResolvedValue(0.01)
    expect(await draw(event, { ...request, quote })).toMatchObject({ status: 'error', error: expect.stringContaining('Not enough OpenRouter') })
    expect(drawOpenRouterPicture).not.toHaveBeenCalled()
    expect(drawPicture).not.toHaveBeenCalled()
    expect(pictures.busy()).toBe(false)
  })

  it('draws with NanoGPT, with its own key, model and rendering, once the price was reviewed', async () => {
    const settings = { ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, engine: 'nanogpt' as const, nanogptModel: 'vendor/portrait', nanogptStyle: 'anime' as const } }
    vi.mocked(getSettings).mockResolvedValue(settings)
    vi.mocked(readNanoGptBalance).mockResolvedValue(5)
    vi.mocked(planNanoGptImage).mockResolvedValue({ model: 'vendor/portrait', parameters: {}, costUsd: 0.03, detail: 'NanoGPT' })
    const toJPEG = vi.fn(() => Buffer.from('light avatar'))
    vi.mocked(nativeImage.createFromPath).mockReturnValue({ isEmpty: () => false, getSize: () => ({ width: 1024, height: 2048 }), resize: () => ({ toPNG: () => Buffer.alloc(3_000_000), toJPEG }) } as unknown as Electron.NativeImage)
    vi.mocked(nativeImage.createFromBuffer).mockReturnValue({ isEmpty: () => false, toJPEG: () => Buffer.from('jpeg output') } as unknown as Electron.NativeImage)
    vi.mocked(drawNanoGptPicture).mockResolvedValue({ image: Buffer.from('generated image'), costUsd: 0.03 })

    const quoted = await handler(IPC.picturesQuote)(event, true)
    expect(quoted).toMatchObject({ ok: true, quote: { currency: 'usd', amount: 0.03, balance: 5 } })
    expect(keys.get).toHaveBeenLastCalledWith('picture:nanogpt')
    const request = { chatId, messageId: 'reply', text: 'She sits beside a window.' }
    expect(await handler(IPC.picturesDraw)(event, request)).toMatchObject({ status: 'error', error: expect.stringContaining('price before drawing') })
    expect(drawNanoGptPicture).not.toHaveBeenCalled()

    expect(await handler(IPC.picturesDraw)(event, { ...request, quote: (quoted as { quote: object }).quote })).toMatchObject({ status: 'done', costUsd: 0.03 })
    expect(drawNanoGptPicture).toHaveBeenCalledWith('test-token', expect.objectContaining({ reference: { bytes: Buffer.from('light avatar'), mime: 'image/jpeg' }, prompt: expect.stringContaining('anime illustration') }))
    expect(db.getMessages(chatId)[0]!.pictures!.at(-1)).toMatchObject({ engine: 'nanogpt', model: 'vendor/portrait', costUsd: 0.03 })
  })

  it('writes keywords for a model of a service that was trained on them', async () => {
    const settings = { ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, engine: 'nanogpt' as const, nanogptModel: 'wai-illustrious-xl' } }
    vi.mocked(getSettings).mockResolvedValue(settings)
    vi.mocked(readNanoGptBalance).mockResolvedValue(5)
    vi.mocked(planNanoGptImage).mockResolvedValue({ model: 'wai-illustrious-xl', parameters: {}, costUsd: 0.01, detail: 'NanoGPT' })
    vi.mocked(nativeImage.createFromPath).mockReturnValue({ isEmpty: () => false, getSize: () => ({ width: 400, height: 600 }), resize: () => ({ toPNG: () => Buffer.from('avatar') }) } as unknown as Electron.NativeImage)
    vi.mocked(nativeImage.createFromBuffer).mockReturnValue({ isEmpty: () => false, toJPEG: () => Buffer.from('jpeg output') } as unknown as Electron.NativeImage)
    vi.mocked(drawNanoGptPicture).mockResolvedValue({ image: Buffer.from('generated image') })
    const described = (await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })) as { text: string }
    expect(described.text).toBe('blue coat, walking, snow')
    const { quote } = (await handler(IPC.picturesQuote)(event, true)) as { quote: object }
    await handler(IPC.picturesDraw)(event, { chatId, messageId: 'reply', text: described.text, quote })
    expect(vi.mocked(drawNanoGptPicture).mock.calls[0]![1].prompt).toBe('blue coat, walking, snow, solo, masterpiece, best quality')
  })

  it('knows which models read keywords', () => {
    const reads = (engine: 'novelai' | 'comfyui' | 'nanogpt' | 'openrouter', model = ''): boolean =>
      drawsFromProse({ ...DEFAULT_SETTINGS.picture, engine, nanogptModel: model, openrouterModel: model })
    expect(reads('novelai')).toBe(false)
    expect(reads('comfyui')).toBe(true)
    expect(drawsFromProse({ ...DEFAULT_SETTINGS.picture, engine: 'comfyui', comfyStyle: 'anime' })).toBe(false)
    for (const model of ['pony-diffusion-v6', 'cyberrealistic-pony', 'noobai-xl', 'animagine-xl-4', 'circlestone/anima']) expect(reads('nanogpt', model)).toBe(false)
    for (const model of ['vidu-q2-reference', 'bytedance-seed/seedream-4.5', 'qwen-image-3', 'wan-2.2', 'vendor/animate-x']) expect(reads('openrouter', model)).toBe(true)
  })

  it('draws with the user\'s ComfyUI, without a key or a price', async () => {
    const settings = { ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, engine: 'comfyui' as const, comfyUrl: '192.168.1.20:8188' } }
    vi.mocked(getSettings).mockResolvedValue(settings)
    vi.mocked(findComfyFiles).mockResolvedValue({ model: 'm', encoder: 'e', vae: 'v' })
    vi.mocked(readComfyDevice).mockResolvedValue('RTX 5070 Ti')
    const resize = vi.fn(() => ({ toPNG: () => Buffer.from('avatar pixels') }))
    vi.mocked(nativeImage.createFromPath).mockReturnValue({ isEmpty: () => false, getSize: () => ({ width: 400, height: 600 }), resize } as unknown as Electron.NativeImage)
    vi.mocked(nativeImage.createFromBuffer).mockReturnValue({ isEmpty: () => false, toJPEG: () => Buffer.from('jpeg output') } as unknown as Electron.NativeImage)
    vi.mocked(drawComfyPicture).mockResolvedValue(Buffer.from('generated image'))

    expect(await handler(IPC.picturesCheck)(event)).toEqual({ ok: true, engine: 'comfyui', device: 'RTX 5070 Ti' })
    const quoted = (await handler(IPC.picturesQuote)(event, true)) as { quote: object }
    expect(quoted).toMatchObject({ ok: true, quote: { currency: 'none', amount: 0, balance: null } })
    const result = await handler(IPC.picturesDraw)(event, { chatId, messageId: 'reply', text: 'She sits beside a window.', quote: quoted.quote })
    expect(result).toMatchObject({ status: 'done', account: null })
    expect(resize).toHaveBeenCalledWith({ width: 832, height: 1248, quality: 'best' })
    ask.mockResolvedValue({ status: 'done', text: `POSE: ${'She sits. '.repeat(150)}\nHEAD: Level.` })
    const described = await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })
    expect(described).toMatchObject({ status: 'done', text: expect.stringContaining('Level.') })
    expect(ask.mock.calls[0]![2]).toMatchObject({ maxTokens: 800, messages: [{ content: expect.stringContaining('HEAD: ') }, {}] })
    expect(drawComfyPicture).toHaveBeenCalledWith('http://192.168.1.20:8188', { model: 'qwen', prompt: expect.stringContaining('realistic photograph'), reference: Buffer.from('avatar pixels') })
    expect(keys.get).not.toHaveBeenCalled()
    expect(db.getMessages(chatId)[0]!.pictures!.at(-1)).toMatchObject({ engine: 'comfyui', model: 'qwen-image-2.1-turbo' })

    // Anime: another model, told who it draws, in keywords.
    vi.mocked(getSettings).mockResolvedValue({ ...settings, picture: { ...settings.picture, comfyStyle: 'anime' } })
    ask.mockResolvedValue({ status: 'done', text: 'WHO: 1girl, red hair\nACTION: She opens the window.\nSCENE: upper body, window\nCLOTHES: unknown' })
    const tags = (await handler(IPC.picturesDescribe)(event, { chatId, messageId: 'reply', requestId: 'describe' })) as { text: string; withCard: boolean }
    expect(tags).toMatchObject({ status: 'done', text: '1girl, red hair\nShe opens the window.\nupper body, window', withCard: true })
    const anime = (await handler(IPC.picturesQuote)(event, true)) as { quote: object }
    expect(anime.quote).toMatchObject({ detail: 'Anima Turbo' })
    expect(findAnimaFiles).toHaveBeenCalledWith('http://192.168.1.20:8188', true)
    await handler(IPC.picturesDraw)(event, { chatId, messageId: 'reply', text: tags.text, quote: anime.quote })
    expect(drawComfyPicture).toHaveBeenLastCalledWith('http://192.168.1.20:8188', { model: 'anima', prompt: expect.stringMatching(/^masterpiece.*solo, 1girl, red hair/), reference: Buffer.from('avatar pixels') })
    expect(db.getMessages(chatId)[0]!.pictures!.at(-1)).toMatchObject({ engine: 'comfyui', model: 'anima-base-v1.0-turbo' })
  })

  it('sends avatar pixels to OpenRouter and persists the image, model and reported cost', async () => {
    const quote = useOpenRouter()
    const avatar = Buffer.from('clean avatar pixels')
    const resize = vi.fn(() => ({ toPNG: () => avatar }))
    vi.mocked(nativeImage.createFromPath).mockReturnValue({ isEmpty: () => false, getSize: () => ({ width: 600, height: 800 }), resize } as unknown as Electron.NativeImage)
    vi.mocked(nativeImage.createFromBuffer).mockReturnValue({ isEmpty: () => false, toJPEG: () => Buffer.from('jpeg output') } as unknown as Electron.NativeImage)
    vi.mocked(drawOpenRouterPicture).mockResolvedValue({ image: Buffer.from('generated image'), costUsd: 0.04 })
    const result = await handler(IPC.picturesDraw)(event, { chatId, messageId: 'reply', text: 'She sits beside a window.', quote })
    expect(result).toMatchObject({ status: 'done', costUsd: 0.04, account: null })
    expect(drawOpenRouterPicture).toHaveBeenCalledWith('test-token', expect.objectContaining({ reference: avatar, prompt: expect.stringContaining('realistic photograph') }))
    expect(resize).toHaveBeenCalledWith({ width: 600, height: 800, quality: 'best' })
    const saved = db.getMessages(chatId)[0]!.pictures![0]!
    expect(saved).toMatchObject({ engine: 'openrouter', model: 'bytedance-seed/seedream-4.5', costUsd: 0.04 })
    expect(readFileSync(join(folder, 'pictures', `${saved.id}.jpg`)).toString()).toBe('jpeg output')
    expect(drawPicture).not.toHaveBeenCalled()
    expect(pictures.busy()).toBe(false)
  })
})
