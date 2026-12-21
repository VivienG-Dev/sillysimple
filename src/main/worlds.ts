import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { parseWorld, worldFile } from '@core/cards/parseCard'
import type { LorebookEntry, World } from '@shared/types'

// Worlds: notes several characters share (places, people, events), written once. Each is
// a .json file in the app's "worlds" folder, a lorebook in the layout cards use, so it
// can be opened in SillyTavern too. A world's id is its file name without the extension;
// a card says which world its character is in (extensions.sillysimple.world), and a
// character is in one at most.

const MAX_WORLD_BYTES = 10 * 1024 * 1024

let directory = ''

export function initWorlds(folder: string): void {
  directory = folder // Made when the first world is saved.
}

/** Every world, by name. A file that is not one is left alone. */
export async function listWorlds(): Promise<World[]> {
  const worlds = await Promise.all((await worldFiles()).map((name) => read(name)))
  return worlds.filter((world) => world !== null).sort((a, b) => a.name.localeCompare(b.name))
}

/** Null when there is no such world (any more): its characters then simply have none. */
export async function getWorld(id: string | undefined): Promise<World | null> {
  const name = id ? await fileNameOf(id) : null
  return name ? read(name) : null
}

export async function worldPath(id: string): Promise<string | null> {
  const name = await fileNameOf(id)
  return name ? join(directory, name) : null
}

export async function writeWorld(id: string | null, name: string, entries: LorebookEntry[]): Promise<World> {
  if (!name.trim()) throw new Error('A world needs a name.')
  await mkdir(directory, { recursive: true })
  const existing = id ? await fileNameOf(id) : null
  // The end of a new name is drawn at random: a card brought from another computer must not
  // find itself in a world it has nothing to do with.
  const fileName = existing ?? `${slugOf(name)}-${crypto.randomUUID().slice(0, 8)}.json`
  const path = join(directory, fileName)
  const before = existing ? (JSON.parse(await readFile(path, 'utf8')) as unknown) : null
  const written = JSON.stringify(worldFile(before, name, entries), null, 2)
  if (written.length > MAX_WORLD_BYTES) throw new Error('This world is too large.')
  await writeFile(`${path}.tmp`, written)
  await rename(`${path}.tmp`, path)
  return (await read(fileName))!
}

async function read(fileName: string): Promise<World | null> {
  try {
    return parseWorld(idOf(fileName), JSON.parse(await readFile(join(directory, fileName), 'utf8')))
  } catch {
    return null
  }
}

async function worldFiles(): Promise<string[]> {
  const names = await readdir(directory).catch(() => [])
  return names.filter((name) => !name.startsWith('.') && extname(name).toLowerCase() === '.json').sort()
}

async function fileNameOf(id: string): Promise<string | null> {
  // Looked up in the real listing: an id like "../settings" finds nothing.
  return (await worldFiles()).find((name) => idOf(name) === id) ?? null
}

const idOf = (fileName: string): string => basename(fileName, extname(fileName))

function slugOf(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return slug || 'world'
}
