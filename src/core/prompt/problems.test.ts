import { describe, expect, it } from 'vitest'
import { EMPTY_CHARACTER } from '@shared/defaults'
import type { Character } from '@shared/types'
import { buildMessages } from './buildMessages'
import { cleanProblems, lengthWith, problemRequest, problemsNote, repeatedPhrases, REPLY_PROBLEMS, withProblem } from './problems'
import { isRewrite, rewriteCue } from './rewrite'

const mara: Character = { ...EMPTY_CHARACTER, id: 'mara', name: 'Mara', description: 'A lighthouse keeper.', lorebook: null }
const history = [
  { role: 'user' as const, content: 'Hello.' },
  { role: 'assistant' as const, content: 'She tilts her head to the side. "Hm."' },
  { role: 'user' as const, content: 'Who are you?' },
]
const last = (input: Partial<Parameters<typeof buildMessages>[0]>): string =>
  buildMessages({ character: mara, persona: { name: 'Dean', description: '' }, systemPrompt: '', history, ...input }).at(-1)!.content

describe('what the user finds wrong with a reply', () => {
  it('keeps only known problems, each once', () => {
    expect(cleanProblems(['repeats', 'nonsense', 'repeats', 3])).toEqual(['repeats'])
    expect(cleanProblems('repeats')).toEqual([])
  })

  it('never keeps too short and too long together', () => {
    expect(withProblem(['short', 'repeats'], 'long')).toEqual(['repeats', 'long'])
    expect(withProblem(['long'], 'short')).toEqual(['short'])
  })

  it('changes the length to aim for, and nothing else', () => {
    expect(lengthWith(['short'], 300)).toBe(480)
    expect(lengthWith(['long'], 300)).toBe(180)
    expect(lengthWith(['puppets', 'repeats'], 300)).toBe(300)
    expect(problemsNote(['short'])).toBe('')
  })

  it('is a rewrite only with a problem the app knows', () => {
    for (const problem of REPLY_PROBLEMS) expect(isRewrite({ kind: 'fix', problem })).toBe(true)
    expect(isRewrite({ kind: 'fix' })).toBe(false)
    expect(isRewrite({ kind: 'fix', problem: 'boring' })).toBe(false)
  })

  it('has something to say for each, with the version on screen', () => {
    for (const problem of REPLY_PROBLEMS) {
      const cue = rewriteCue({ kind: 'fix', problem }, 'She smiles.', 300)
      expect(cue).toContain('She smiles.')
      expect(cue).toContain('It is wrong in one way')
      expect(cue.startsWith('[') && cue.endsWith(']')).toBe(true)
    }
  })
})

describe('repeated phrases', () => {
  it('finds the runs of words a reply shares with the earlier ones', () => {
    const earlier = ['*She tilts her head to the side.* "Hm."', 'A smile tugs at the corner of her lips.']
    expect(repeatedPhrases('She tilts her head to the side, and a smile tugs at the corner of her mouth.', earlier)).toEqual([
      'a smile tugs at the corner of her',
      'She tilts her head to the side',
    ])
  })

  it('finds nothing in a fresh reply, or without earlier ones', () => {
    expect(repeatedPhrases('Rain on the glass. She counts the ships.', ['She tilts her head to the side.'])).toEqual([])
    expect(repeatedPhrases('She tilts her head to the side.', [])).toEqual([])
  })

  it('names them to the model', () => {
    const request = problemRequest('repeats', 'She tilts her head to the side.', ['She tilts her head to the side again.'], 300)
    expect(request).toContain('"She tilts her head to the side"')
  })
})

describe('a chat that keeps to it', () => {
  it('is reminded at the end of every request', () => {
    expect(last({ problems: ['puppets'] })).toMatch(/Who are you\?[\s\S]*Never write what Dean says/)
    expect(last({})).not.toContain('Keep to this')
  })

  it('is not reminded in the middle of a reply being finished', () => {
    expect(last({ problems: ['puppets'], continuing: true, history: history.slice(0, 2) })).not.toContain('Keep to this')
  })
})
