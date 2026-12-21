import type { Character, LorebookEntry, World, WorldDraft } from '@shared/types'

/** An empty lorebook note, as the editor adds one and as "Describe your character" fills them in. */
export function newLoreEntry(): LorebookEntry {
  return {
    name: '',
    keys: [],
    secondaryKeys: [],
    selective: false,
    constant: false,
    enabled: true,
    caseSensitive: false,
    content: '',
    insertionOrder: 100,
    position: 'before_char',
    source: null,
  }
}

/** A saved world as the editor changes it. `others`: the characters besides the one in the editor. */
export function worldDraftOf(world: World, others: readonly Character[]): WorldDraft {
  return {
    id: world.id,
    name: world.name,
    entries: toPlain(world.entries),
    members: others.filter((character) => character.worldId === world.id).map((character) => character.id),
  }
}

/** Whether a note says something, or will once it is finished: the empty ones are not saved. */
export function isWrittenEntry(entry: LorebookEntry): boolean {
  return Boolean(entry.content.trim()) || entry.keys.length > 0 || entry.source !== null
}
