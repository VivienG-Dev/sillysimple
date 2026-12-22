import { describe, expect, it } from 'vitest'
import { noteRequest, readNote } from './writeNote'

const maren = { name: 'Maren', tagline: 'Captain', description: 'Commands a ship.', personality: '' }
const ashby = { name: 'Ashby', tagline: '', description: 'Hunts her.', personality: '' }

describe('a note written by the model', () => {
  it('is asked for with who knows it, what is known, and what it is about', () => {
    const [system, user] = noteRequest({ characters: [maren, ashby], shared: true, about: 'the harbour', known: ['The reef is deadly.', ' '], scenes: ['Three places are set.'] })
    expect(system!.content).toContain('all of them know it: Maren, Ashby')
    for (const text of ['Commands a ship.', 'The reef is deadly.', 'Three places are set.', 'about: the harbour']) expect(user!.content).toContain(text)
  })

  it('belongs to one character in their own lorebook, and is chosen by the model when nothing was typed', () => {
    const [system, user] = noteRequest({ characters: [maren], shared: false, about: ' ', known: [], scenes: [] })
    expect(system!.content).toContain('the life of Maren')
    expect(user!.content).toContain('Choose something new')
  })

  it('is read while it comes, and without its labels', () => {
    expect(readNote('TITLE: The fi')).toEqual({ title: 'The fi', keys: [], content: '' })
    expect(readNote('**TITLE:** The fire\n**KEYWORDS:** fire, "harbour", fire\n**NOTE:** The harbour burned.\nNobody says who.')).toEqual({
      title: 'The fire',
      keys: ['fire', 'harbour'],
      content: 'The harbour burned.\nNobody says who.',
    })
    expect(readNote('KEYWORDS: fire\nThe harbour burned.')).toEqual({ title: '', keys: ['fire'], content: 'The harbour burned.' })
  })
})
