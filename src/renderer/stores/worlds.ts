import type { World, WorldDraft } from '@shared/types'

// The worlds characters share, read by the main process (see src/main/worlds.ts).

export const useWorldsStore = defineStore('worlds', () => {
  const worlds = ref<World[]>([])

  async function load(): Promise<void> {
    worlds.value = await window.api.worlds.list()
  }

  const find = (id: string | null | undefined): World | null => worlds.value.find((world) => world.id === id) ?? null

  /** Saves a world and who is in it. */
  async function save(draft: WorldDraft): Promise<World> {
    const saved = await window.api.worlds.save(toPlain(draft))
    await Promise.all([load(), useCharactersStore().load()]) // Its members' cards changed too.
    return saved
  }

  async function remove(id: string): Promise<void> {
    await window.api.worlds.remove(id)
    await Promise.all([load(), useCharactersStore().load()])
  }

  return { worlds, load, find, save, remove }
})
