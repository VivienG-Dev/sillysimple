import type { ReplyProblem } from '@shared/types'
import { countWords, rewriteWords } from './rewrite'

// "Something's off" (Vivien, 21 December): the user says what is wrong with a reply in
// plain words, without knowing a single setting, and the app puts it right. Two halves:
//
// - the reply is written again, with what was wrong said plainly (see rewriteCue);
// - the chat keeps to it: until the user takes it back, every reply of that chat is
//   reminded of it. A rewrite alone would mend one reply and leave the habit.
//
// "Too short" and "too long" are kept as a length, not as a reminder: the model is told
// one length to aim for, never two that contradict each other (see lengthWith).

export const REPLY_PROBLEMS: readonly ReplyProblem[] = ['puppets', 'repeats', 'character', 'passive', 'short', 'long']

export function isReplyProblem(value: unknown): value is ReplyProblem {
  return REPLY_PROBLEMS.includes(value as ReplyProblem)
}

/** A list as saved or sent: what is not a problem is dropped, and each comes once. */
export function cleanProblems(value: unknown): ReplyProblem[] {
  if (!Array.isArray(value)) return []
  return REPLY_PROBLEMS.filter((problem) => value.includes(problem))
}

/** The chat's list with one more. "Too short" takes the place of "too long", and the other way round. */
export function withProblem(problems: readonly ReplyProblem[], added: ReplyProblem): ReplyProblem[] {
  const opposite = added === 'short' ? 'long' : added === 'long' ? 'short' : null
  return cleanProblems([...problems.filter((problem) => problem !== opposite), added])
}

const LONGER = 1.6
const SHORTER = 0.6
const LEAST_TOKENS = 60

/** The reply length of a chat, in tokens: the setting, more or less when its replies were found too short or too long. */
export function lengthWith(problems: readonly ReplyProblem[], maxTokens: number): number {
  if (problems.includes('short')) return Math.round(maxTokens * LONGER)
  if (problems.includes('long')) return Math.max(LEAST_TOKENS, Math.round(maxTokens * SHORTER))
  return maxTokens
}

/** What is said again at the end of every request while the chat keeps to it. */
const REMINDERS: Partial<Record<ReplyProblem, string>> = {
  puppets:
    'Never write what {{user}} says, does, thinks or feels, not even a small gesture. Stop where it is {{user}}\'s turn.',
  repeats:
    'Do not reuse phrases, gestures or images from the earlier replies, and do not begin or end like them.',
  character:
    "Stay true to {{char}}'s description and personality in every line: their way of speaking, what they know, what they would and would not do. Being agreeable is not a reason to change them.",
  passive:
    '{{char}} takes the lead: in each reply they do, decide or reveal something that moves the scene forward, instead of waiting for {{user}}.',
}

/** The reminder for a chat, in brackets like the other notes. Empty when there is nothing to keep to. */
export function problemsNote(problems: readonly ReplyProblem[]): string {
  const lines = problems.flatMap((problem) => REMINDERS[problem] ?? [])
  return lines.length > 0 ? `[Keep to this: ${lines.join(' ')}]` : ''
}

/**
 * What is wrong and what to do about it, completing the note of a rewrite. `earlier`:
 * the character's replies before this one, the latest last.
 */
export function problemRequest(problem: ReplyProblem, shown: string, earlier: readonly string[], maxTokens: number): string {
  const words = countWords(shown)
  switch (problem) {
    case 'puppets':
      return "It is wrong in one way: it speaks or acts for {{user}}. Write it again without a single word, gesture, thought or feeling of {{user}}'s. Keep the rest, and end where {{user}} can answer."
    case 'repeats': {
      const phrases = repeatedPhrases(shown, earlier)
      const openings = earlier.slice(-3).map(openingWords).filter(Boolean)
      return (
        'It is wrong in one way: it repeats the earlier replies. Write a fresh reply to the same moment, with other words, other gestures and another way in.' +
        (phrases.length > 0 ? ` Do not use these again: ${phrases.map((phrase) => `"${phrase}"`).join(', ')}.` : '') +
        (openings.length > 0 ? ` The earlier replies began with ${openings.map((opening) => `"${opening}"`).join(', ')}: begin another way.` : '')
      )
    }
    case 'character':
      return "It is wrong in one way: it does not sound like {{char}}. Read {{char}}'s description and personality again, and write the reply {{char}} would really give: their voice, their manners, their limits. What happens may change if {{char}} would not have done it."
    case 'passive':
      return 'It is wrong in one way: nothing happens in it. Write it again so that {{char}} does, decides or reveals something that changes the scene, and leaves {{user}} something to react to.'
    case 'short':
      return `It is wrong in one way: it is too short. Write it again, about ${rewriteWords('longer', words, maxTokens)} words. Stay in the same moment and go further into it, with more detail, without repeating anything.`
    case 'long':
      return `It is wrong in one way: it is too long. Write it again, about ${rewriteWords('shorter', words, maxTokens)} words. Keep what matters most and drop the rest.`
  }
}

/** The first words of a reply, without its asterisks and quotes. */
function openingWords(text: string): string {
  return plain(text).split(' ').slice(0, 6).join(' ')
}

/** On one line, without the marks that could close the note early or the asterisks of an action. */
function plain(text: string): string {
  return text.replace(/[*_"“”«»[\]{}]/g, '').replace(/\s+/g, ' ').trim()
}

const RUN = 4
const MOST_PHRASES = 5

/**
 * The runs of four words or more that `text` shares with the `earlier` replies, longest
 * first: naming them is what makes a model drop them. The latest six replies are read.
 */
export function repeatedPhrases(text: string, earlier: readonly string[]): string[] {
  const wordsOf = (value: string): string[] => plain(value).split(' ').filter(Boolean)
  const key = (word: string): string => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

  const known = new Set<string>()
  for (const reply of earlier.slice(-6)) {
    const keys = wordsOf(reply).map(key)
    for (let at = 0; at + RUN <= keys.length; at++) known.add(keys.slice(at, at + RUN).join(' '))
  }

  const words = wordsOf(text)
  const keys = words.map(key)
  const found: string[] = []
  for (let at = 0; at + RUN <= words.length; at++) {
    let end = at
    while (end + RUN <= words.length && known.has(keys.slice(end, end + RUN).join(' '))) end++
    if (end === at) continue
    const last = end + RUN - 1
    found.push(words.slice(at, last).join(' ').replace(/[\s,;:.!?…—–-]+$/u, ''))
    at = last - 1
  }
  return [...new Set(found)]
    .filter((phrase) => phrase.length >= 14)
    .sort((a, b) => b.length - a.length)
    .slice(0, MOST_PHRASES)
    .map((phrase) => phrase.slice(0, 120))
}
