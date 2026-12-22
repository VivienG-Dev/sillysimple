import { writtenTitle } from './writtenTitle'
import type { LlmMessage } from '@core/prompt/buildMessages'
import type { NoteAuthor } from '@shared/types'

// "Write one for me" in a list of notes: a lorebook, a shared world, what everyone knows in
// a story. The model invents one thing that fits the characters and the notes there are, or
// writes about what the user named.

const PERSON_LENGTH = 1200
const KNOWN_LENGTH = 2400

export interface NoteSubject {
  characters: NoteAuthor[]
  /** Known to all of them; otherwise it belongs to the first one alone. */
  shared: boolean
  /** What the user typed as its title or keywords. Empty: the model chooses. */
  about: string
  /** The notes there are, so as to agree with them and not say them again. */
  known: string[]
  /** How the story begins, when there is one. */
  scenes: string[]
}

export function noteRequest(note: NoteSubject): LlmMessage[] {
  const people = note.characters
    .map((character) => `${character.name}${character.tagline ? ` (${character.tagline})` : ''}\n${`${character.description}\n${character.personality}`.trim().slice(0, PERSON_LENGTH)}`)
    .join('\n\n')
  const names = note.characters.map((character) => character.name).filter(Boolean)
  const known = note.known.filter((text) => text.trim()).join('\n').slice(0, KNOWN_LENGTH)
  const scenes = note.scenes.filter((text) => text.trim()).join('\n\n').slice(0, KNOWN_LENGTH)
  const about = note.about.trim()

  return [
    {
      role: 'system',
      content: [
        'You write background notes for an interactive story. A note is a fact a character knows, such as a place, a person, a group or something that happened.',
        note.shared && names.length > 1
          ? `The note is about the world, and all of them know it: ${names.join(', ')}. It is not the secret of one of them.`
          : `The note is about the life of ${names[0] || 'the character'}: their past, a place or a person close to them.`,
        'Write 2 to 4 plain sentences in the third person, concrete enough to be used in a scene: names, details, what is at stake. Call people by their names.',
        'Agree with everything you are given, and do not say again what the notes already say.',
        'Answer in three parts, with nothing before or after. The first line starts with TITLE: followed by the name of the place, the person or the event it is about.',
        'The second line starts with KEYWORDS: followed by 2 to 5 words, with commas between them, that people would really say when they talk about it.',
        'The third line starts with NOTE: followed by the sentences.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `The characters:\n\n${people}`,
        known && `The notes there are:\n${known}`,
        scenes && `How the story begins:\n${scenes}`,
        about ? `Write the note about: ${about}` : 'Choose something new that would make their story richer.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ]
}

/** What the model wrote so far, read while it comes. */
export function readNote(written: string): { title: string; keys: string[]; content: string } {
  const title = /^\W*TITLE\W*:(.*)$/im.exec(written)?.[1] ?? ''
  const keys = /^\W*KEYWORDS?\W*:(.*)$/im.exec(written)?.[1] ?? ''
  const start = /^\W*NOTE\W*:[*_ ]*/im.exec(written)
  const content = start
    ? written.slice(start.index + start[0].length)
    : // A small model may forget the label: what is neither the title nor the keywords is the note.
      written.replace(/^\W*(TITLE|KEYWORDS?)\W*:.*$/gim, '')
  return {
    title: writtenTitle(title),
    keys: [...new Set(keys.split(',').map(writtenTitle).filter(Boolean))].slice(0, 8),
    content: content.trim(),
  }
}
