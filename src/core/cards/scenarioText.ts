import { withoutComments } from '@core/prompt/comments'

// A card's scenario as the chat screen shows it, above the first message. Cards write it
// in many ways: a sentence or two, but also JSON ({ "Setting": "…" }), W++ and bracketed
// lists ([Scenario: ("…" + "…")]), Markdown, HTML. The model reads it as it is; the user
// gets the words alone, in plain sentences. The card itself is not changed.

/** `scenario` as plain text: the sentences, without the brackets, quotes and keys around them. */
export function readableScenario(scenario: string): string {
  const text = withoutComments(scenario).trim()
  if (!text) return ''
  // "{{char}} waits…" starts with a brace too, but is no JSON.
  const fromJson = /^(\[|\{(?!\{))/.test(text) ? jsonText(text) : null
  return tidy(fromJson ?? listText(text))
}

/** The string values of a JSON scenario, in order, one paragraph each. Null when it is not JSON. */
function jsonText(text: string): string | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  const parts: string[] = []
  const walk = (node: unknown): void => {
    if (typeof node === 'string') parts.push(node.trim())
    else if (typeof node === 'number' || typeof node === 'boolean') parts.push(String(node))
    else if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') Object.values(node).forEach(walk)
  }
  walk(value)
  return parts.filter(Boolean).join('\n\n')
}

/** A W++ or bracketed scenario: [Scenario: ("one" + "two")] -> "Scenario: one, two". Plain text is left as it is. */
function listText(text: string): string {
  return text
    .replace(/["“”]\s*\+\s*["“”]/g, ', ')
    .replace(/\(\s*["“]/g, '')
    .replace(/["”]\s*\)/g, '')
    .replace(/^\s*(?:\[|\{(?!\{))\s*|\s*(?:\]|(?<!\})\})\s*$/g, '')
}

/** Markdown and HTML marks out, spaces and blank lines tidied. */
function tidy(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
