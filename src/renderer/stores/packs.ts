import type { PackDraft, StoryPack } from '@shared/types'

// The story packs of the library, and the one just opened from a file, which is only being
// looked at until its characters are added (see src/main/packs.ts).

export const usePacksStore = defineStore('packs', () => {
  const packs = ref<StoryPack[]>([])
  const opened = ref<StoryPack | null>(null)

  /** Not worth keeping the app from starting: without it, the library only has no packs. */
  async function load(): Promise<void> {
    packs.value = await window.api.packs.list().catch(() => [])
  }

  const find = (id: string): StoryPack | null => packs.value.find((pack) => pack.id === id) ?? (opened.value?.id === id ? opened.value : null)

  /** Reads a pack file the user dropped or picked. */
  async function openFile(file: File): Promise<StoryPack> {
    const pack = await window.api.packs.open(window.api.characters.pathForFile(file))
    opened.value = pack.added ? null : pack
    await load()
    return pack
  }

  /** Makes these members the user's own characters. */
  async function add(id: string, keys: string[]): Promise<void> {
    try {
      await window.api.packs.add(id, keys)
    } finally {
      // Even when it stopped halfway: some of them may be there.
      await Promise.all([load(), useCharactersStore().load(), useWorldsStore().load()])
    }
    opened.value = null
  }

  async function save(draft: PackDraft, cover?: Uint8Array | null): Promise<StoryPack> {
    const saved = await window.api.packs.save(toPlain(draft), cover)
    await load()
    return saved
  }

  async function remove(id: string, withCharacters: boolean): Promise<void> {
    try {
      await window.api.packs.remove(id, withCharacters)
    } finally {
      await Promise.all([load(), useCharactersStore().load()])
    }
  }

  return { packs, opened, load, find, openFile, add, save, remove }
})
