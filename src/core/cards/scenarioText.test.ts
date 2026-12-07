import { describe, expect, it } from 'vitest'
import { readableScenario } from './scenarioText'

describe('readableScenario', () => {
  it('leaves a plain scenario as it is', () => {
    expect(readableScenario('Rain on the harbour. {{user}} arrives late.')).toBe('Rain on the harbour. {{user}} arrives late.')
  })

  it('keeps only the words of a JSON scenario, one paragraph per value', () => {
    const json = '{ "The World Anvil": { "Setting & Atmosphere": "A small bedroom turned studio.", "Mood": "Tense." } }'
    expect(readableScenario(json)).toBe('A small bedroom turned studio.\n\nTense.')
  })

  it('takes the brackets, quotes and plus signs out of a W++ scenario', () => {
    expect(readableScenario('[Scenario: ("a stormy night" + "an old inn")]')).toBe('Scenario: a stormy night, an old inn')
  })

  it('leaves {{char}} and {{user}} at the start or the end alone', () => {
    expect(readableScenario('{{char}} waits for {{user}}')).toBe('{{char}} waits for {{user}}')
  })

  it('leaves out comments and marks', () => {
    expect(readableScenario('**Night.** <!-- for the model --> The <b>inn</b> is full.')).toBe('Night. The inn is full.')
  })
})
