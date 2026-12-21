import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseCard } from '@core/cards/parseCard'
import { activateLorebook, withWorld } from '@core/prompt/lorebook'
import { EMPTY_CHARACTER } from '@shared/defaults'
import type { LorebookEntry } from '@shared/types'
import { createCharacter, getCharacter, initCharacters, setWorld, sharedCard, updateCharacter } from './characters'
import { getWorld, initWorlds, listWorlds, writeWorld } from './worlds'

const note = (content: string, keys: string[], more: Partial<LorebookEntry> = {}): LorebookEntry => ({
  name: '',
  keys,
  secondaryKeys: [],
  selective: false,
  constant: false,
  enabled: true,
  caseSensitive: false,
  content,
  insertionOrder: 100,
  position: 'before_char',
  source: null,
  ...more,
})
const harbour = note('The harbour burned ten years ago.', ['harbour'])
const macros = { char: 'Mara', user: 'Dean' }

let folder = ''
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'worlds-'))
  await initCharacters(join(folder, 'characters'))
  initWorlds(join(folder, 'worlds'))
})

describe('worlds', () => {
  it('are none at first, and are read back as they were saved', async () => {
    expect(await listWorlds()).toEqual([])
    const saved = await writeWorld(null, 'Cinder Sea', [harbour])
    expect(saved.id).toMatch(/^cinder-sea-[0-9a-f]{8}$/)
    expect(await listWorlds()).toEqual([saved])
    expect(saved.entries[0]).toMatchObject({ content: harbour.content, keys: ['harbour'] })
  })

  it('keep their file when renamed, and what the app does not show in it', async () => {
    const { id } = await writeWorld(null, 'Cinder Sea', [harbour])
    const file = join(folder, 'worlds', `${id}.json`)
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), extensions: { other: 1 } }))
    const world = (await getWorld(id))!
    await writeWorld(id, 'Ash Sea', [...world.entries, note('Ships vanish.', ['ship'])])
    expect(await listWorlds()).toHaveLength(1)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ name: 'Ash Sea', extensions: { other: 1 } })
    expect((await getWorld(id))?.entries).toHaveLength(2)
  })

  it('can be empty, and need a name', async () => {
    expect((await writeWorld(null, 'New', [])).entries).toEqual([])
    await expect(writeWorld(null, '  ', [])).rejects.toThrow('name')
  })

  it('are only found in their folder', async () => {
    writeFileSync(join(folder, 'secret.json'), '{"entries":[]}')
    expect(await getWorld('../secret')).toBeNull()
    expect(await getWorld(undefined)).toBeNull()
  })
})

describe('a character in a world', () => {
  it('says so in their card, and keeps it through an edit that does not touch it', async () => {
    const { id } = await createCharacter({ ...EMPTY_CHARACTER, name: 'Mara' })
    expect((await setWorld(id, 'sea-1')).worldId).toBe('sea-1')
    expect((await updateCharacter(id, { ...EMPTY_CHARACTER, name: 'Mara B.' })).worldId).toBe('sea-1')
    expect((await updateCharacter(id, { ...EMPTY_CHARACTER, name: 'Mara', worldId: 'sea-2' })).worldId).toBe('sea-2')
    expect((await updateCharacter(id, { ...EMPTY_CHARACTER, name: 'Mara', worldId: null })).worldId).toBeUndefined()
  })

  it('knows its notes, after their own', () => {
    const mara = { lorebook: { name: '', scanDepth: null, tokenBudget: null, entries: [note('Mara lit the fire.', ['harbour'], { insertionOrder: 5 })] } }
    const both = withWorld(mara, { name: 'Sea', entries: [harbour] })
    expect(activateLorebook(both.lorebook, ['The harbour?'], { macros, tokenBudget: 500 }).before).toEqual([harbour.content, 'Mara lit the fire.'])
    // Room for one: their own stays.
    expect(activateLorebook(both.lorebook, ['The harbour?'], { macros, tokenBudget: 8 }).before).toEqual(['Mara lit the fire.'])
    expect(withWorld(mara, null)).toBe(mara)
  })

  it('has them without a lorebook of their own', () => {
    const alone = withWorld({ lorebook: null }, { name: 'Sea', entries: [harbour] })
    expect(activateLorebook(alone.lorebook, ['The harbour?'], { macros, tokenBudget: 500 }).before).toEqual([harbour.content])
  })

  it('leaves the app with the notes inside the card, and the app\'s own copy unchanged', async () => {
    const { id } = await createCharacter({ ...EMPTY_CHARACTER, name: 'Mara', lorebookEntries: [note('Mara has a scar.', ['scar'])], worldId: 'sea-1' })
    const shared = parseCard(JSON.parse(new TextDecoder().decode(await sharedCard(id, [harbour]))))
    expect(shared.lorebook?.entries.map((entry) => entry.content)).toEqual(['Mara has a scar.', harbour.content])
    expect(shared.worldId).toBeUndefined()
    const kept = await getCharacter(id)
    expect(kept?.worldId).toBe('sea-1')
    expect(kept?.lorebook?.entries).toHaveLength(1)
  })
})
