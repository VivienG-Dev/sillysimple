import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { IPC } from '@shared/ipc'
import { openChatDatabase, type ChatDatabase } from './chatDatabase'
import { portraitFile } from './characters'
import type { KeyStore } from './keyStore'
import { drawPicture, readAccount } from './novelai'
import { registerPictures, type Pictures } from './pictures'

vi.mock('electron', () => ({
  app: {},
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: vi.fn() },
  nativeImage: { createFromPath: vi.fn(() => ({ isEmpty: () => true })) },
}))
vi.mock('./characters', () => ({
  getCharacter: vi.fn(async () => ({ id: 'mina', name: 'Mina', description: 'Red hair, green eyes, a white dress.' })),
  portraitFile: vi.fn(),
}))
vi.mock('./settings', () => ({
  getSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, picture: { engine: 'novelai', model: 'curated' } })),
}))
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
})
