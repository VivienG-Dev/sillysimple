import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_CHARACTER } from '@shared/defaults'
import type { Character, LorebookEntry, PackDraft } from '@shared/types'
import { createCharacter, getCharacter, initCharacters, listCharacters, setFavorite, setVoice } from './characters'
import { addPack, forgetCharacter, getPack, initPacks, listPacks, openPack, packPicture, packNotes, rememberSceneChat, removePack, savePack, sceneChat, writePackFile } from './packs'
import { initWorlds, listWorlds, writeWorld } from './worlds'
import { createZip, openZip } from './zip'

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const note: LorebookEntry = { name: 'The fire', keys: ['fire'], secondaryKeys: [], selective: false, constant: false, enabled: true, caseSensitive: false, content: 'The harbour burned.', insertionOrder: 100, position: 'before_char', source: null }

/** A computer of its own: its characters, worlds and packs. */
async function computer(): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), 'packs-'))
  await initCharacters(join(folder, 'characters'))
  initWorlds(join(folder, 'worlds'))
  initPacks(join(folder, 'packs'))
  return folder
}

let maren: Character, ashby: Character, yara: Character
let file = ''

/** Someone makes a pack of three characters, two of them in a world, and shares it. */
async function makePack(more: Partial<PackDraft> = {}, cover?: Uint8Array): Promise<string> {
  const world = await writeWorld(null, 'The Cinder Sea', [note])
  maren = await createCharacter({ ...EMPTY_CHARACTER, name: 'Maren Kell', firstMessage: 'Easy.', alternateGreetings: ['Again?'], worldId: world.id }, PIXEL)
  ashby = await createCharacter({ ...EMPTY_CHARACTER, name: 'Commodore Ashby', worldId: world.id })
  yara = await createCharacter({ ...EMPTY_CHARACTER, name: 'Yara' })
  await setFavorite(maren.id, true)
  await setVoice(maren.id, 'elevenlabs', { id: 'my-own-voice', name: 'Mine' })
  const pack = await savePack(
    {
      id: null,
      name: 'The Cinder Sea',
      line: 'A burned harbour.',
      author: 'Lunecrow',
      members: [maren.id, ashby.id, yara.id],
      notes: [],
      scenes: [
        { id: null, title: 'The dinner', text: 'Three places are set for {{user}}.', members: [ashby.id, maren.id] },
        { id: null, title: 'Empty', text: '', members: [yara.id] },
      ],
      ...more,
    },
    cover,
  )
  file = join(mkdtempSync(join(tmpdir(), 'shared-')), 'The Cinder Sea.storypack')
  await writePackFile(pack.id, file)
  return pack.id
}

beforeEach(async () => {
  await computer()
})

describe('a pack made here', () => {
  it('shows the characters as they are, and only the scenes that say something', async () => {
    const id = await makePack()
    const pack = (await getPack(id))!
    expect(pack).toMatchObject({ own: true, added: true, name: 'The Cinder Sea' })
    expect(pack.members.map((member) => [member.name, member.characterId, member.openings])).toEqual([['Maren Kell', maren.id, 2], ['Commodore Ashby', ashby.id, 0], ['Yara', yara.id, 0]])
    expect(pack.scenes).toMatchObject([{ title: 'The dinner', members: [ashby.id, maren.id] }])
    expect(pack.worlds).toEqual([{ name: 'The Cinder Sea', notes: 1, topics: ['The fire'], members: [maren.id, ashby.id] }])
  })

  it('is refused without a name or with a single character', async () => {
    await makePack()
    const draft = { id: null, name: ' ', line: '', author: '', members: [maren.id, ashby.id], notes: [], scenes: [] }
    await expect(savePack(draft)).rejects.toThrow('needs a name')
    await expect(savePack({ ...draft, name: 'Two', members: [maren.id, 'gone'] })).rejects.toThrow('at least two')
  })

  it('keeps the chat of a scene when it is edited, and forgets a deleted character', async () => {
    const id = await makePack()
    const [scene] = (await getPack(id))!.scenes
    await rememberSceneChat(id, scene!.id, 'chat-1')
    await savePack({ id, name: 'Renamed', line: '', author: '', members: [maren.id, ashby.id], notes: [], scenes: [{ id: scene!.id, title: 'Dinner', text: 'Again.', members: [ashby.id, maren.id] }] })
    expect(await sceneChat(id, scene!.id)).toBe('chat-1')
    await forgetCharacter(ashby.id)
    const pack = (await getPack(id))!
    expect(pack.members.map((member) => member.name)).toEqual(['Maren Kell'])
    expect(pack.scenes[0]!.members).toEqual([maren.id])
  })

  it('made from a chat, goes back to that chat', async () => {
    const id = await makePack({ scenes: [{ id: null, title: '', text: 'Rain.', members: [maren.id, ashby.id], chatId: 'chat-9' }] })
    const [scene] = (await getPack(id))!.scenes
    expect(await sceneChat(id, scene!.id)).toBe('chat-9')
    expect(scene).not.toHaveProperty('chatId')
  })

  it('shares nothing that only concerns its maker', async () => {
    await makePack()
    const zip = await openZip(file)
    const everything = Buffer.concat(await Promise.all(zip.entries.map((entry) => zip.read(entry.name))))
    await zip.close()
    // A card inside a PNG is written in base64.
    const cards = [...everything.toString('latin1').matchAll(/[A-Za-z0-9+/=]{200,}/g)].map(([text]) => Buffer.from(text, 'base64').toString('utf8')).join('') + everything.toString('utf8')
    expect(cards).toContain('Maren Kell')
    expect(cards).not.toContain('my-own-voice')
    expect(cards).not.toMatch(/"fav":\s*true/)
  })
})

describe('the notes of a pack', () => {
  const secret = { ...note, name: 'The pardon', keys: ['pardon'], content: 'Ashby signed a pardon.' }

  it('stay in the pack: the same character can be in two packs that say different things', async () => {
    const first = await makePack({ notes: [secret] })
    const other = await savePack({ id: null, name: 'Elsewhere', line: '', author: '', members: [maren.id, yara.id], notes: [{ ...note, content: 'There is no sea.' }], scenes: [] })
    expect((await packNotes(first))?.entries.map((entry) => entry.content)).toEqual(['Ashby signed a pardon.'])
    expect((await packNotes(other.id))?.entries.map((entry) => entry.content)).toEqual(['There is no sea.'])
    expect((await getCharacter(maren.id))!.worldId).toBe(maren.worldId)
    expect((await getCharacter(yara.id))!.worldId).toBeUndefined()
    expect((await listWorlds())[0]!.entries).toHaveLength(1)
  })

  it('are known to every character of whoever receives it', async () => {
    await makePack({ notes: [secret] })
    await computer()
    const { id } = await openPack(file)
    await addPack(id, ['0', '1', '2'])
    const worlds = await listWorlds()
    for (const character of await listCharacters()) {
      expect(worlds.find((world) => world.id === character.worldId)!.entries.map((entry) => entry.content)).toContain('Ashby signed a pardon.')
    }
    expect(worlds.map((world) => world.entries.length).sort()).toEqual([1, 2])
    expect(await packNotes(id)).toBeNull()
  })
})

describe('a pack received from someone', () => {
  it('adds nothing while it is only looked at', async () => {
    await makePack({}, PIXEL)
    const folder = await computer()
    const pack = await openPack(file)
    expect(pack).toMatchObject({ own: false, added: false, author: 'Lunecrow' })
    expect(pack.members.map((member) => member.characterId)).toEqual([null, null, null])
    expect(pack.scenes).toMatchObject([{ title: 'The dinner', members: ['1', '0'] }])
    expect(await listCharacters()).toEqual([])
    expect(readdirSync(folder)).toEqual(['characters'])
    expect((await packPicture(pack.id, '0'))?.length).toBeGreaterThan(PIXEL.length)
    expect(await packPicture(pack.id, '1')).toBeNull()
    expect(await packPicture(pack.id, 'cover')).toEqual(PIXEL)
  })

  it('makes each one an ordinary character, together in one world', async () => {
    await makePack()
    await computer()
    const { id } = await openPack(file)
    const pack = await addPack(id, ['0', '1', '2'])
    expect(pack.added).toBe(true)
    const characters = await listCharacters()
    expect(characters.map((character) => character.name).sort()).toEqual(['Commodore Ashby', 'Maren Kell', 'Yara'])
    const [world, ...more] = await listWorlds()
    expect(more).toEqual([])
    expect(world).toMatchObject({ name: 'The Cinder Sea', entries: [{ content: 'The harbour burned.' }] })
    const mine = (name: string): Character => characters.find((character) => character.name === name)!
    expect([mine('Maren Kell').worldId, mine('Commodore Ashby').worldId, mine('Yara').worldId]).toEqual([world!.id, world!.id, undefined])
    expect(mine('Maren Kell').favorite).toBeUndefined()
    expect(mine('Maren Kell').portraitUrl).toBeTruthy()
    expect((await listPacks()).map((item) => item.id)).toEqual([id])
  })

  it('lets someone left out, or deleted since, be added later, once', async () => {
    await makePack()
    await computer()
    const { id } = await openPack(file)
    let pack = await addPack(id, ['0'])
    expect(pack.members.map((member) => member.characterId !== null)).toEqual([true, false, false])
    pack = await addPack(id, ['0', '1'])
    expect(await listCharacters()).toHaveLength(2)
    expect(await listWorlds()).toHaveLength(1)
    const [first, second] = pack.members
    expect((await getCharacter(first!.characterId!))!.worldId).toBe((await getCharacter(second!.characterId!))!.worldId)

    await forgetCharacter(first!.characterId!)
    expect((await getPack(id))!.members[0]!.characterId).toBeNull()
  })

  it('is recognised when its file is opened again, and can be passed on', async () => {
    await makePack()
    await computer()
    const { id } = await openPack(file)
    await addPack(id, ['0', '1', '2'])
    expect(await openPack(file)).toMatchObject({ id, added: true })
    const again = `${file}.copy`
    await writePackFile(id, again)
    expect(await openPack(again)).toMatchObject({ id, added: true })
    await removePack(id)
    expect(await listPacks()).toEqual([])
    expect(await listCharacters()).toHaveLength(3)
  })

  it('refuses another file with a clear message', async () => {
    const text = join(mkdtempSync(join(tmpdir(), 'other-')), 'notes.storypack')
    writeFileSync(text, 'hello, this is only a text file, and rather a short one')
    await expect(openPack(text)).rejects.toThrow('not a story')
    const zip = await createZip(text)
    await zip.add('hello.txt', Buffer.from('hello'))
    await zip.close()
    await expect(openPack(text)).rejects.toThrow('not a story')
    await expect(addPack('../settings', ['0'])).rejects.toThrow('not open any more')
  })
})
