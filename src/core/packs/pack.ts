import { writtenTitle } from '@core/cards/writtenTitle'
import type { LlmMessage } from '@core/prompt/buildMessages'

// A story pack: several characters, the world they share and scenes to start from, in one
// file to hand to someone else. The file (".storypack") is an ordinary zip:
//
//   pack.json           what is written here
//   characters/1-….png  the cards, as any app reads them
//   worlds/1.json       the worlds those characters are in
//   cover.png           its picture, if it has one
//
// This file knows the layout of pack.json, and how the model is asked for a scene. The
// files themselves are the main process's (src/main/packs.ts).

export const PACK_EXTENSION = 'storypack'
/** Raised by one when older versions of the app could not read the file any more. */
export const PACK_FORMAT = 1
export const MAX_PACK_CHARACTERS = 12
export const MAX_PACK_SCENES = 12
/** As many as a chat can hold (MAX_CHAT_MEMBERS). */
export const MAX_SCENE_CHARACTERS = 4

export interface PackManifest {
  id: string
  name: string
  line: string
  author: string
  characters: { file: string; world?: string }[]
  scenes: ManifestScene[]
  cover?: string
}

export interface ManifestScene {
  title: string
  /** The message the chat opens on, told by the first character of the scene. */
  text: string
  /** Who is in it: places in `characters`. */
  characters: number[]
}

const NOT_A_PACK = 'This file is not a story made with SillySimple.'

export function writeManifest(pack: PackManifest): Record<string, unknown> {
  return { app: 'SillySimple', kind: 'story pack', format: PACK_FORMAT, ...pack }
}

/**
 * Reads pack.json. A pack comes from someone else: only what is expected is kept, cut to a
 * sensible length. A scene that names a character the pack does not have is left out.
 */
export function readManifest(json: unknown): PackManifest {
  if (!isRecord(json) || json['kind'] !== 'story pack') throw new Error(NOT_A_PACK)
  if (typeof json['format'] !== 'number') throw new Error(NOT_A_PACK)
  if (json['format'] > PACK_FORMAT) throw new Error('This story was made with a newer version of SillySimple. Update the app, then open it.')

  const id = line(json['id'], 64)
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) throw new Error(NOT_A_PACK)

  const characters = list(json['characters'])
    .filter((item) => typeof item['file'] === 'string')
    .slice(0, MAX_PACK_CHARACTERS)
    .map((item) => ({ file: item['file'] as string, ...(typeof item['world'] === 'string' && { world: item['world'] }) }))
  if (characters.length === 0) throw new Error('This story has no characters in it.')

  const scenes = list(json['scenes'])
    .map((item): ManifestScene => ({
      title: line(item['title'], 80),
      text: typeof item['text'] === 'string' ? item['text'].trim().slice(0, 20_000) : '',
      characters: Array.isArray(item['characters']) ? [...new Set(item['characters'] as unknown[])].filter((place): place is number => Number.isInteger(place)) : [],
    }))
    .filter((scene) => scene.text && scene.characters.length > 0 && scene.characters.length <= MAX_SCENE_CHARACTERS && scene.characters.every((place) => place >= 0 && place < characters.length))
    .slice(0, MAX_PACK_SCENES)

  return {
    id,
    name: line(json['name'], 80) || 'Story',
    line: line(json['line'], 240),
    author: line(json['author'], 60),
    characters,
    scenes,
    ...(typeof json['cover'] === 'string' && { cover: json['cover'] }),
  }
}

// --- A scene written by the model ---------------------------------------------------

export interface SceneCharacter {
  name: string
  tagline: string
  description: string
  personality: string
}

const PERSON_LENGTH = 1200
const NOTES_LENGTH = 1800

/** Asks for the first message of a scene, told by the first of `characters`. `title`: what the user called it, if they did. */
export function sceneRequest(scene: { title: string; characters: SceneCharacter[]; notes: string[]; others: string[] }): LlmMessage[] {
  const names = scene.characters.map((character) => character.name)
  const people = scene.characters
    .map((character) => `${character.name}${character.tagline ? ` (${character.tagline})` : ''}\n${`${character.description}\n${character.personality}`.trim().slice(0, PERSON_LENGTH)}`)
    .join('\n\n')
  const notes = scene.notes.join('\n').slice(0, NOTES_LENGTH)
  const others = scene.others.map(writtenTitle).filter(Boolean)

  return [
    {
      role: 'system',
      content: [
        'You write the opening of an interactive story: the first message a player reads before they answer.',
        `Everyone in the scene must be there and do or say something: ${names.join(', ')}.`,
        'The player is {{user}}, written exactly like that. {{user}} is there too, but never write what {{user}} says, does, thinks or feels.',
        'Write in the present tense, 120 to 200 words. Actions between *asterisks*, spoken words between "quotes".',
        'Something is already going on, and it ends on a moment that calls for {{user}} to answer.',
        'Answer in two parts, with nothing before or after. The first line starts with TITLE: followed by a name you invent for this scene, 2 to 5 words that say where it is or what happens in it.',
        'The next line starts with MESSAGE: followed by the opening.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `The characters:\n\n${people}`,
        notes && `What they all know:\n${notes}`,
        others.length > 0 && `The story already has these scenes, write another one: ${others.join('; ')}`,
        scene.title.trim() ? `The scene to write is called "${scene.title.trim()}".` : 'Choose what happens.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ]
}

/** What the model wrote so far, read while it comes: the title, then the message. */
export function readScene(written: string): { title: string; text: string } {
  const title = /^\W*TITLE\W*:\s*(.*)$/im.exec(written)?.[1] ?? ''
  const start = /^\W*MESSAGE\W*:[*_ ]*/im.exec(written)
  const text = start
    ? written.slice(start.index + start[0].length)
    : // A small model may forget the label: all that is not the title is the message.
      written.replace(/^\W*TITLE\W*:.*$/im, '')
  return { title: writtenTitle(title), text: text.trim() }
}

// --- internals ---------------------------------------------------------------------

function line(value: unknown, length: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : ''
}
function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
