import { describe, expect, it } from 'vitest'
import { PACK_FORMAT, readManifest, readScene, sceneRequest, writeManifest } from './pack'

const manifest = {
  id: 'pack-0001',
  name: 'The Cinder Sea',
  line: 'A burned harbour.',
  author: 'Lunecrow',
  characters: [{ file: 'characters/1.png', world: 'worlds/1.json' }, { file: 'characters/2.json' }],
  scenes: [{ title: 'The dinner', text: 'Three places are set.', characters: [1, 0] }],
}

describe('pack.json', () => {
  it('comes back as it was written', () => {
    expect(readManifest(JSON.parse(JSON.stringify(writeManifest(manifest))))).toEqual(manifest)
  })

  it('refuses what is not a pack, and says when the app is too old', () => {
    expect(() => readManifest({ app: 'SillySimple' })).toThrow('not a story')
    expect(() => readManifest({ ...writeManifest(manifest), id: '../../settings' })).toThrow('not a story')
    expect(() => readManifest({ ...writeManifest(manifest), format: PACK_FORMAT + 1 })).toThrow('newer version')
    expect(() => readManifest({ ...writeManifest(manifest), characters: [] })).toThrow('no characters')
  })

  it('leaves out a scene with nobody, someone unknown, or no text', () => {
    const scenes = [
      { title: 'Nobody', text: 'x', characters: [] },
      { title: 'Unknown', text: 'x', characters: [0, 7] },
      { title: 'Silent', text: ' ', characters: [0] },
      { title: 'Twice', text: 'x', characters: [0, 0, '1'] },
    ]
    expect(readManifest({ ...writeManifest(manifest), scenes }).scenes).toEqual([{ title: 'Twice', text: 'x', characters: [0] }])
  })
})

describe('a scene written by the model', () => {
  const people = [
    { name: 'Maren', tagline: 'Captain', description: 'Commands a ship.', personality: '' },
    { name: 'Ashby', tagline: '', description: 'Hunts her.', personality: '' },
  ]

  it('is asked for with everyone in it, what they know, and the scenes there are', () => {
    const [system, user] = sceneRequest({ title: '', characters: people, notes: ['The harbour burned.'], others: ['The dinner', ''] })
    expect(system!.content).toContain('Maren, Ashby')
    expect(user!.content).toContain('The harbour burned.')
    expect(user!.content).toContain('write another one: The dinner')
    expect(sceneRequest({ title: 'On the reef', characters: people, notes: [], others: [] })[1]!.content).toContain('called "On the reef"')
  })

  it('is not called after the instruction', () => {
    const [system] = sceneRequest({ title: '', characters: people, notes: [], others: ['A few plain words'] })
    expect(system!.content).not.toContain('plain words')
    expect(readScene('TITLE: a few plain words\nMESSAGE: Rain.')).toEqual({ title: '', text: 'Rain.' })
    expect(readScene('TITLE: <The dinner>\nMESSAGE: Rain.').title).toBe('The dinner')
  })

  it('is read while it comes, and without its labels', () => {
    expect(readScene('TITLE: The din')).toEqual({ title: 'The din', text: '' })
    expect(readScene('**TITLE:** "The dinner".\n**MESSAGE:**\n*Ashby pours.* "Sit."')).toEqual({ title: 'The dinner', text: '*Ashby pours.* "Sit."' })
    expect(readScene('*Ashby pours.*')).toEqual({ title: '', text: '*Ashby pours.*' })
  })
})
