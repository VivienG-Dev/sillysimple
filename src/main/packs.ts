import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { parseCardFile, parseWorld, worldFile } from '@core/cards/parseCard'
import { writtenTitle } from '@core/cards/writtenTitle'
import { MAX_PACK_CHARACTERS, MAX_PACK_SCENES, MAX_SCENE_CHARACTERS, PACK_EXTENSION, readManifest, writeManifest, type PackManifest } from '@core/packs/pack'
import { PORTRAIT_SCHEME } from '@shared/ipc'
import type { Character, LorebookEntry, PackDraft, PackMember, StoryPack, World } from '@shared/types'
import { addPackedCard, listCharacters, packedCard } from './characters'
import { getWorld, listWorlds, writeWorld } from './worlds'
import { createZip, openZip } from './zip'

// Story packs, in the app's "packs" folder. Two kinds:
//
//   made here       <id>.json holds everything: who is in it (their ids) and the scenes.
//                   The characters are the user's own, read as they are now, and the file
//                   to share is built when it is asked for. <id>.png is its cover.
//   from a file     <id>.storypack is that file, untouched, and <id>.json what became of
//                   it here: which member is which character, which world was made.
//                   Someone left out, or deleted since, can so be added later.
//
// A pack file is only copied there once the user adds it: until then it is read where it is.

const MAX_CARD_BYTES = 30 * 1024 * 1024
const MAX_WORLD_BYTES = 10 * 1024 * 1024
const MAX_COVER_BYTES = 30 * 1024 * 1024
const ID = /^[a-z0-9-]{8,64}$/i

interface OwnScene {
  id: string
  title: string
  text: string
  members: string[]
}
interface OwnPack {
  own: true
  id: string
  name: string
  line: string
  author: string
  createdAt: number
  members: string[]
  /** What everyone in it knows, here only. Missing in a pack saved before there were any. */
  notes?: LorebookEntry[]
  scenes: OwnScene[]
  /** The chat each scene opened, by scene id. */
  chats: Record<string, string>
}
interface AddedPack {
  own: false
  id: string
  createdAt: number
  /** Member key -> character id. */
  characters: Record<string, string>
  /** World file in the pack -> the world made from it. */
  worlds: Record<string, string>
  chats: Record<string, string>
}
type SavedPack = OwnPack | AddedPack

/** What a pack file holds, pictures apart. */
interface ReadPack {
  manifest: PackManifest
  cards: ReturnType<typeof parseCardFile>[]
  worlds: Map<string, World>
}

let directory = ''
/** The packs being looked at, not added yet: id -> the file they were opened from. */
const opened = new Map<string, string>()
/** Reading a pack goes through every card in it: done once per file. */
const contents = new Map<string, ReadPack>()

export function initPacks(folder: string): void {
  directory = folder // Made when the first pack is kept.
}

/** Every pack of the library, the latest first. One whose file is damaged is left out. */
export async function listPacks(): Promise<StoryPack[]> {
  const characters = await listCharacters()
  const packs: { pack: StoryPack; createdAt: number }[] = []
  for (const saved of await savedPacks()) {
    try {
      packs.push({ pack: await describe(saved, characters), createdAt: saved.createdAt })
    } catch (error) {
      console.warn(`Skipped pack ${saved.id}:`, error instanceof Error ? error.message : error)
    }
  }
  return packs.sort((a, b) => b.createdAt - a.createdAt).map((item) => item.pack)
}

export async function getPack(id: string): Promise<StoryPack | null> {
  const saved = await readSaved(id)
  if (saved) return describe(saved, await listCharacters())
  const file = opened.get(id)
  return file ? describeFile(id, await readPack(file), null, []) : null
}

/** Reads a pack file the user chose. One they already have comes back as it is in their library. */
export async function openPack(file: string): Promise<StoryPack> {
  contents.delete(file) // The same address may hold another file by now.
  const read = await readPack(file)
  const { id } = read.manifest
  const mine = await readSaved(id)
  if (mine) return describe(mine, await listCharacters())
  opened.set(id, file)
  return describeFile(id, read, null, [])
}

/** Makes these members the user's own characters, and keeps the pack. */
export async function addPack(id: string, keys: string[]): Promise<StoryPack> {
  const before = await readSaved(id)
  if (before?.own) throw new Error('This story is made of your own characters.')
  const source = opened.get(id)
  if (!before && !source) throw new Error('This story is not open any more. Open its file again.')
  const saved: AddedPack = before ?? { own: false, id, createdAt: Date.now(), characters: {}, worlds: {}, chats: {} }

  const file = before ? fileOf(id) : source!
  const read = await readPack(file)
  const existing = new Set((await listCharacters()).map((character) => character.id))
  const wanted = read.manifest.characters.flatMap((entry, index) => {
    const key = String(index)
    const already = saved.characters[key]
    return keys.includes(key) && !(already && existing.has(already)) ? [{ key, ...entry }] : []
  })

  if (!before) {
    await mkdir(directory, { recursive: true })
    await copyFile(file, `${fileOf(id)}.tmp`)
    await rename(`${fileOf(id)}.tmp`, fileOf(id))
  }

  const zip = await openZip(fileOf(id))
  try {
    for (const { key, file: cardName, world } of wanted) {
      let worldId: string | null = null
      const shared = world ? read.worlds.get(world) : undefined
      if (world && shared) {
        // Made with the first one who is in it. Deleted since: it is made again.
        const made = await getWorld(saved.worlds[world])
        worldId = made?.id ?? (await writeWorld(null, shared.name, shared.entries.map((entry) => ({ ...entry, source: null })))).id
        saved.worlds[world] = worldId
      }
      const character = await addPackedCard(extname(cardName).toLowerCase(), await zip.read(cardName), worldId)
      saved.characters[key] = character.id
      await writeSaved(saved) // After each one: whatever happens next, none is added twice.
    }
  } finally {
    await zip.close()
  }
  await writeSaved(saved)
  opened.delete(id)
  return describe(saved, await listCharacters())
}

/** Saves a pack made here. `cover`: PNG bytes, null to take it away, undefined to leave it. */
export async function savePack(draft: PackDraft, cover?: Uint8Array | null): Promise<StoryPack> {
  const before = draft.id ? await readSaved(draft.id) : null
  if (draft.id && !before?.own) throw new Error('This story cannot be edited.')
  const characters = await listCharacters()
  const known = new Set(characters.map((character) => character.id))
  const members = [...new Set(draft.members)].filter((id) => known.has(id))
  if (!draft.name.trim()) throw new Error('The story needs a name.')
  if (members.length < 2) throw new Error('A story needs at least two characters.')
  if (members.length > MAX_PACK_CHARACTERS) throw new Error(`A story can hold ${MAX_PACK_CHARACTERS} characters at most.`)
  if (cover && (cover.length > MAX_COVER_BYTES || !isPng(cover))) throw new Error('This picture cannot be used as a cover.')

  const scenes = draft.scenes
    .map((scene) => ({
      id: scene.id ?? crypto.randomUUID(),
      title: scene.title.trim(),
      text: scene.text.trim(),
      members: [...new Set(scene.members)].filter((id) => members.includes(id)).slice(0, MAX_SCENE_CHARACTERS),
      chatId: scene.chatId,
    }))
    .filter((scene) => scene.text && scene.members.length > 0)
    .slice(0, MAX_PACK_SCENES)

  const kept = before?.own ? before : null
  const taken = scenes.flatMap(({ id, chatId }) => (chatId ? [[id, chatId]] : []))
  const saved: OwnPack = {
    own: true,
    id: kept?.id ?? crypto.randomUUID(),
    createdAt: kept?.createdAt ?? Date.now(),
    name: draft.name.trim(),
    line: draft.line.trim(),
    author: draft.author.trim(),
    members,
    notes: draft.notes.map((entry) => ({ ...entry, source: null })),
    scenes: scenes.map(({ chatId: _chat, ...scene }) => scene),
    chats: Object.fromEntries([...Object.entries(kept?.chats ?? {}), ...taken].filter(([scene]) => scenes.some((item) => item.id === scene))),
  }
  await mkdir(directory, { recursive: true })
  if (cover) await writeFile(coverOf(saved.id), cover)
  if (cover === null) await rm(coverOf(saved.id), { force: true })
  await writeSaved(saved)
  return describe(saved, characters)
}

/** Writes the pack as a file to share. */
export async function writePackFile(id: string, target: string): Promise<void> {
  const saved = await readSaved(id)
  if (!saved) throw new Error('This story is not in your library any more.')
  if (!saved.own) return copyFile(fileOf(id), target)

  const all = await listCharacters()
  const people = saved.members.flatMap((memberId) => all.find((character) => character.id === memberId) ?? [])
  if (people.length === 0) throw new Error('None of its characters are in your library any more.')
  // Whoever gets the pack gets new characters, and a character is in one world: the notes of
  // the pack go into the world they are in, or make one named after the pack.
  const notes = saved.notes ?? []
  const worlds = new Map<string, { name: string; entries: LorebookEntry[]; file: string }>()
  for (const { worldId = '' } of people) {
    if (worlds.has(worldId)) continue
    const world = await getWorld(worldId)
    const entries = [...(world?.entries ?? []), ...notes].map((entry) => ({ ...entry, source: null }))
    if (entries.length > 0) worlds.set(worldId, { name: world?.name ?? saved.name, entries, file: `worlds/${worlds.size + 1}.json` })
  }
  const cards = await Promise.all(people.map((character) => packedCard(character.id)))
  const files = people.map((character, index) => `characters/${index + 1}-${character.id.replace(/[^\p{L}\p{N}-]+/gu, '-')}${cards[index]!.extension}`)
  const cover = await readFile(coverOf(id)).catch(() => null)
  const manifest: PackManifest = {
    id: saved.id,
    name: saved.name,
    line: saved.line,
    author: saved.author,
    characters: people.map((character, index) => {
      const world = worlds.get(character.worldId ?? '')
      return { file: files[index]!, ...(world && { world: world.file }) }
    }),
    scenes: saved.scenes
      .map((scene) => ({ title: scene.title, text: scene.text, characters: scene.members.map((member) => people.findIndex((character) => character.id === member)) }))
      .filter((scene) => !scene.characters.includes(-1)),
    ...(cover && { cover: 'cover.png' }),
  }

  // Under another name first: a file that failed halfway never looks like a good one.
  const unfinished = `${target}.part`
  try {
    const zip = await createZip(unfinished)
    try {
      await zip.add('pack.json', json(writeManifest(manifest)))
      if (cover) await zip.add('cover.png', cover, { compress: false })
      for (const { name, entries, file } of worlds.values()) await zip.add(file, json(worldFile(null, name, entries)))
      for (const [index, card] of cards.entries()) await zip.add(files[index]!, card.bytes, { compress: card.extension !== '.png' })
    } finally {
      await zip.close()
    }
    await rename(unfinished, target)
  } finally {
    await rm(unfinished, { force: true })
  }
}

/** Takes the pack out of the library. Its characters are not touched. */
export async function removePack(id: string): Promise<void> {
  if (!(await readSaved(id))) return
  for (const file of [savedFileOf(id), fileOf(id), coverOf(id)]) await rm(file, { force: true })
  contents.delete(fileOf(id))
}

/** What everyone knows in the chats this pack opens. Null for a pack from a file: its characters know it by their world. */
export async function packNotes(id: string | undefined): Promise<Pick<World, 'name' | 'entries'> | null> {
  const saved = id ? await readSaved(id) : null
  return saved?.own && saved.notes?.length ? { name: saved.name, entries: saved.notes } : null
}

/** The chat a scene opened last. */
export async function sceneChat(id: string, sceneId: string): Promise<string | null> {
  return (await readSaved(id))?.chats[sceneId] ?? null
}
export async function rememberSceneChat(id: string, sceneId: string, chatId: string): Promise<void> {
  const saved = await readSaved(id)
  if (saved) await writeSaved({ ...saved, chats: { ...saved.chats, [sceneId]: chatId } })
}

/**
 * A character was deleted. Another one may get the same id one day, and must not find
 * itself in a pack it has nothing to do with.
 */
export async function forgetCharacter(characterId: string): Promise<void> {
  for (const saved of await savedPacks()) {
    if (saved.own) {
      if (!saved.members.includes(characterId)) continue
      const others = (ids: string[]): string[] => ids.filter((id) => id !== characterId)
      const scenes = saved.scenes.map((scene) => ({ ...scene, members: others(scene.members) })).filter((scene) => scene.members.length > 0)
      await writeSaved({ ...saved, members: others(saved.members), scenes })
    } else if (Object.values(saved.characters).includes(characterId)) {
      await writeSaved({ ...saved, characters: Object.fromEntries(Object.entries(saved.characters).filter(([, id]) => id !== characterId)) })
    }
  }
}

/** The picture of a member, or the cover ("cover"). Null when there is none. */
export async function packPicture(id: string, key: string): Promise<Uint8Array | null> {
  if (!ID.test(id)) return null
  if (key === 'cover') {
    const own = await readFile(coverOf(id)).catch(() => null)
    if (own) return own
  }
  const file = opened.get(id) ?? fileOf(id)
  const read = await readPack(file).catch(() => null)
  const name = key === 'cover' ? read?.manifest.cover : read?.manifest.characters[Number(key)]?.file
  if (!name || extname(name).toLowerCase() !== '.png') return null
  const zip = await openZip(file)
  try {
    const bytes = await readEntry(zip, name, MAX_CARD_BYTES)
    return isPng(bytes) ? bytes : null
  } catch {
    return null
  } finally {
    await zip.close()
  }
}

// --- internals ---------------------------------------------------------------------

const savedFileOf = (id: string): string => join(directory, `${id}.json`)
const fileOf = (id: string): string => join(directory, `${id}.${PACK_EXTENSION}`)
const coverOf = (id: string): string => join(directory, `${id}.png`)
const json = (value: unknown): Uint8Array => Buffer.from(JSON.stringify(value, null, 2), 'utf8')
const isPng = (bytes: Uint8Array): boolean => bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47

async function savedPacks(): Promise<SavedPack[]> {
  const names = await readdir(directory).catch(() => [])
  const packs = await Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => readSaved(name.slice(0, -'.json'.length))))
  return packs.filter((pack) => pack !== null)
}

async function readSaved(id: string): Promise<SavedPack | null> {
  if (!ID.test(id)) return null // Also blocks an id like "../settings".
  try {
    const saved = JSON.parse(await readFile(savedFileOf(id), 'utf8')) as SavedPack
    return saved.id === id ? saved : null
  } catch {
    return null
  }
}

async function writeSaved(saved: SavedPack): Promise<void> {
  const file = savedFileOf(saved.id)
  await writeFile(`${file}.tmp`, json(saved))
  await rename(`${file}.tmp`, file)
}

type Zip = Awaited<ReturnType<typeof openZip>>

/** Takes one file out, never a larger one than it should be: the pack comes from someone else. */
async function readEntry(zip: Zip, name: string, most: number): Promise<Buffer> {
  const entry = zip.entries.find((item) => item.name === name)
  if (!entry) throw new Error('This story is incomplete: a file is missing in it.')
  if (entry.size > most) throw new Error('This story holds a file that is too large.')
  return zip.read(name)
}

async function readPack(file: string): Promise<ReadPack> {
  const known = contents.get(file)
  if (known) return known

  const zip = await openZip(file).catch(() => {
    throw new Error('This file is not a story made with SillySimple, or it is damaged.')
  })
  try {
    if (!zip.entries.some((entry) => entry.name === 'pack.json')) throw new Error('This file is not a story made with SillySimple.')
    let content: unknown
    try {
      content = JSON.parse((await readEntry(zip, 'pack.json', MAX_WORLD_BYTES)).toString('utf8'))
    } catch {
      throw new Error('This file is not a story made with SillySimple, or it is damaged.')
    }
    const manifest = readManifest(content)

    const cards: ReadPack['cards'] = []
    const worlds = new Map<string, World>()
    for (const { file: name, world } of manifest.characters) {
      cards.push(parseCardFile(name, await readEntry(zip, name, MAX_CARD_BYTES)))
      if (!world || worlds.has(world)) continue
      const parsed = parseWorld(world, JSON.parse((await readEntry(zip, world, MAX_WORLD_BYTES)).toString('utf8')))
      if (parsed) worlds.set(world, parsed)
    }
    const read = { manifest, cards, worlds }
    contents.set(file, read)
    return read
  } finally {
    await zip.close()
  }
}

async function describe(saved: SavedPack, characters: Character[]): Promise<StoryPack> {
  if (!saved.own) return describeFile(saved.id, await readPack(fileOf(saved.id)), saved, characters)

  const people = saved.members.flatMap((id) => characters.find((character) => character.id === id) ?? [])
  const worlds = (await listWorlds())
    .map((world) => ({ world, members: people.filter((character) => character.worldId === world.id).map((character) => character.id) }))
    .filter(({ members }) => members.length > 0)
  const notes = saved.notes ?? []
  const cover = await readFile(coverOf(saved.id)).catch(() => null)
  return {
    id: saved.id,
    name: saved.name,
    line: saved.line,
    author: saved.author,
    own: true,
    added: true,
    members: people.map((character) => ({ ...memberOf(character.id, character), portraitUrl: character.portraitUrl, characterId: character.id })),
    scenes: saved.scenes.map((scene) => ({ ...scene, title: writtenTitle(scene.title), started: false })),
    notes,
    worlds: [
      ...(notes.length > 0 ? [{ ...worldSummary({ id: '', name: 'In this story', entries: notes }), inPack: true, members: people.map((character) => character.id) }] : []),
      ...worlds.map(({ world, members }) => ({ ...worldSummary(world), members })),
    ],
    // The size tells one cover from the next one at the same address.
    ...(cover && { coverUrl: `${PORTRAIT_SCHEME}://pack/${saved.id}/cover?v=${cover.length}` }),
  }
}

function describeFile(id: string, read: ReadPack, saved: AddedPack | null, characters: Character[]): StoryPack {
  const { manifest, cards, worlds } = read
  return {
    id,
    name: manifest.name,
    line: manifest.line,
    author: manifest.author,
    own: false,
    added: saved !== null,
    members: cards.map((card, index) => {
      const key = String(index)
      // Once in the library, a member is shown as they are there, with whatever was changed.
      const mine = characters.find((character) => character.id === saved?.characters[key])
      const picture = manifest.characters[index]!.file.toLowerCase().endsWith('.png') ? `${PORTRAIT_SCHEME}://pack/${id}/${key}` : undefined
      return { ...memberOf(key, mine ?? card), portraitUrl: mine ? mine.portraitUrl : picture, characterId: mine?.id ?? null }
    }),
    scenes: manifest.scenes.map((scene, index) => ({
      id: String(index),
      title: scene.title,
      text: scene.text,
      members: scene.characters.map(String),
      started: false,
    })),
    notes: [],
    worlds: [...worlds].map(([file, world]) => ({
      ...worldSummary(world),
      members: manifest.characters.flatMap((entry, index) => (entry.world === file ? [String(index)] : [])),
    })),
    ...(manifest.cover && { coverUrl: `${PORTRAIT_SCHEME}://pack/${id}/cover` }),
  }
}

type Told = Pick<Character, 'name' | 'tagline' | 'firstMessage' | 'alternateGreetings'>

function memberOf(key: string, card: Told): Omit<PackMember, 'characterId' | 'portraitUrl'> {
  return {
    key,
    name: card.name,
    tagline: card.tagline,
    openings: [card.firstMessage, ...card.alternateGreetings].filter((text) => text.trim()).length,
    firstMessage: card.firstMessage,
  }
}

function worldSummary(world: World): { name: string; notes: number; topics: string[] } {
  const topicOf = (entry: LorebookEntry): string => entry.name.trim() || entry.keys[0]?.trim() || ''
  return { name: world.name, notes: world.entries.length, topics: world.entries.map(topicOf).filter(Boolean).slice(0, 8) }
}
