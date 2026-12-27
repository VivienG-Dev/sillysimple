import { readParagraphs, SPOKEN } from './format'

// A message as speech bubbles (Settings › Appearance › Chat layout): what is said goes in
// bubbles, what is told stays outside, as in a manga. This file only decides what is which;
// ChatMessage draws it.
//
// Two ways of writing roleplay have to work:
// - quotes for speech, the rest is told:  She waves. "Hi."
// - asterisks for actions, the rest is said:  *She waves.* Hi.
// A message with neither cannot be told apart, and goes in one bubble whole.

export interface MessagePart {
  kind: 'said' | 'told'
  /** Safe HTML, made of <p>. In a bubble, the few told words left inside are marked `aside`. */
  html: string
}

/** Told words that finish the sentence of what is said stay in its bubble, up to this many characters: "Come on," she says, already leaving. */
const TAG_LENGTH = 160
/** Narration takes over: from this much telling on… */
const LONG_TELLING = 900
/** …with less than this share of speech, italics would tire the eye. */
const LITTLE_SPEECH = 0.1

/** The text of a piece of HTML, as the user reads it. */
const plain = (html: string): string =>
  html.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()

/** True inside <em> or <strong>: cutting there would leave a tag open. */
const insideTag = (html: string, index: number): boolean => {
  const before = html.slice(0, index)
  return (before.match(/<(em|strong)\b/g)?.length ?? 0) > (before.match(/<\/(em|strong)>/g)?.length ?? 0)
}

/** Quotes are also put around a word (the word "tax"). Speech ends as a sentence does, or starts where one may. */
function isSpeech(quote: string, before: string): boolean {
  if (/[.!?…,;~♪—–-]["”»\s]*$/.test(plain(quote))) return true
  const lead = plain(before)
  return lead === '' || /[.!?…,:;—–"”»]$/.test(lead)
}

/** A `thought` in a paragraph (see format.ts). */
const THOUGHT = '<em class="thought">'

interface Piece {
  kind: 'said' | 'told'
  html: string
}

/**
 * Cuts a paragraph where speech between quotes starts and ends. `open`: more of it is still
 * to come. `last`: nothing comes after it, and a reply may have stopped there at its length limit.
 */
function cutAtQuotes(html: string, open: boolean, last = open): Piece[] {
  const pieces: Piece[] = []
  let from = 0
  const add = (kind: Piece['kind'], piece: string): void => {
    if (plain(piece) || piece.includes('\u0000')) pieces.push({ kind, html: piece })
  }
  for (const match of html.matchAll(SPOKEN)) {
    if (insideTag(html, match.index) || !isSpeech(match[0], html.slice(0, match.index))) continue
    add('told', html.slice(from, match.index))
    add('said', match[0])
    from = match.index + match[0].length
  }

  // A quote that is not closed: speech that goes on in the next paragraph, as novels write
  // it, a reply that stopped at its length limit, or speech being written. Without this a reply would jump into its bubble at the
  // closing quote only.
  const rest = html.slice(from)
  const start = rest.search(/&quot;|“|«/)
  const unclosed = start >= 0 && !insideTag(html, from + start) && !/^(&quot;[\s\S]*&quot;|“[^”]*”|«[^»]*»)/.test(rest.slice(start))
  if (unclosed && (open || !plain(html.slice(0, from + start)) || (last && isSpeech('', html.slice(0, from + start))))) {
    add('told', rest.slice(0, start))
    add('said', rest.slice(start))
  } else {
    add('told', rest)
  }
  return pieces
}

/** Cuts a paragraph at its *actions*. An action opens the paragraph or follows a sentence; elsewhere it is a stressed word. */
function cutAtActions(html: string): Piece[] {
  const pieces: Piece[] = []
  let from = 0
  for (const match of html.matchAll(/<em(?: class="thought")?>[^<]*<\/em>/g)) {
    const before = plain(html.slice(from, match.index))
    const after = html.slice(match.index + match[0].length)
    // "*Wait*, no." stresses its first word.
    if ((before !== '' && !/[.!?…~♪—–"”»]$/.test(before)) || /^[,;:.!?…]/.test(after)) continue
    if (plain(html.slice(from, match.index))) pieces.push({ kind: 'said', html: html.slice(from, match.index) })
    pieces.push({ kind: 'told', html: match[0] })
    from = match.index + match[0].length
  }
  if (plain(html.slice(from)) || html.slice(from).includes('\u0000')) pieces.push({ kind: 'said', html: html.slice(from) })
  return pieces
}

/** An asterisk whose pair the model forgot: outside a bubble it only gets in the way. Not a line of them, which parts two scenes. */
const withoutStray = (html: string): string => html.replace(/(^|\s)\*(?=[^\s*])|(?<=[^\s*])\*(?=\s|$)/g, '$1')

const aside = (html: string): string => `<span class="aside">${html}</span>`

/**
 * Puts back in the bubble the told words that belong to the sentence being said, which a
 * small letter gives away: "Heavy," he repeats, "by a box." Decided from its first letter,
 * so that nothing moves in or out of a bubble while the reply is being written.
 */
function withAsides(all: Piece[]): Piece[] {
  const pieces = all.map(({ kind, html }) => ({ kind, html: kind === 'told' ? withoutStray(html) : html }))
  const result: Piece[] = []
  for (let index = 0; index < pieces.length; index++) {
    const piece = pieces[index]!
    const last = result.at(-1)
    const next = pieces[index + 1]
    const words = plain(piece.html)

    // "Kara:" before what Kara says.
    if (piece.kind === 'told' && next?.kind === 'said' && /^<strong class="speaker">[^<]*<\/strong>\s*$/.test(piece.html)) {
      result.push({ kind: 'said', html: piece.html + next.html })
      index++
      continue
    }
    if (piece.kind === 'told' && last?.kind === 'said' && !piece.html.includes('\u0000')) {
      // The end of the sentence stays, what comes after it is telling.
      if (/^[\p{Ll},;]/u.test(words)) {
        const cut = [...piece.html.matchAll(/[.!?…]+(?=\s+\S)/g)].map((match) => match.index + match[0].length).find((at) => !insideTag(piece.html, at))
        const sentence = piece.html.slice(0, cut)
        if (plain(sentence).length <= TAG_LENGTH) {
          last.html += aside(sentence)
          if (cut !== undefined) result.push({ kind: 'told', html: piece.html.slice(cut) })
          else if (next?.kind === 'said') {
            // The same breath: the speech goes on in the same bubble.
            last.html += next.html
            index++
          }
          continue
        }
      }
    }
    result.push({ ...piece })
  }
  return result
}

const toPart = ({ kind, html }: Piece, finish: (html: string) => string): MessagePart => ({ kind, html: `<p>${finish(html.trim())}</p>` })

/** True when a message sets its speech or its actions apart, so that it can be cut into bubbles. */
export function tellsApart(text: string): boolean {
  const { paragraphs } = readParagraphs(text, { media: false })
  return paragraphs.some(({ html, action }) => action || html.includes(THOUGHT) || cutAtQuotes(html, false).some((piece) => piece.kind === 'said') || cutAtActions(html).some((piece) => piece.kind === 'told'))
}

/**
 * The parts of a message, in order: what is said (a bubble each) and what is told.
 *
 * `streaming`: it is still being written. Nothing says yet whether speech will come, so a
 * text without any is taken as told, unless `plainTalker`: this character's last message
 * had nothing to tell apart, and this one will most likely be alike.
 */
export function messageParts(text: string, options: { media?: boolean; streaming?: boolean; plainTalker?: boolean } = {}): MessagePart[] {
  const { paragraphs, finish } = readParagraphs(text, options)
  if (paragraphs.length === 0) return []

  const quoted = paragraphs.map(({ html }, index) => cutAtQuotes(html, !!options.streaming && index === paragraphs.length - 1, index === paragraphs.length - 1))
  if (quoted.some((pieces) => pieces.some((piece) => piece.kind === 'said'))) {
    return quoted.flatMap((pieces) => withAsides(pieces)).map((piece) => toPart(piece, finish))
  }

  const whole = paragraphs.map(({ html }) => `<p>${finish(html)}</p>`).join('')
  // Thoughts, and prose around them that says nothing out loud: a story told, not a line said.
  if (paragraphs.some(({ html }) => html.includes(THOUGHT)) && !paragraphs.some(({ html, action }) => action || html.includes('<em>'))) {
    return [{ kind: 'told', html: whole }]
  }

  const acted = paragraphs.map(({ html, action }): Piece[] => (action ? [{ kind: 'told', html }] : cutAtActions(html)))
  const hasActions = acted.some((pieces) => pieces.some((piece) => piece.kind === 'told'))
  if (hasActions) {
    // Speech over several paragraphs is one bubble: only an action comes between two.
    const parts: MessagePart[] = []
    for (const part of acted.flat().map((piece) => toPart(piece, finish))) {
      const last = parts.at(-1)
      if (part.kind === 'said' && last?.kind === 'said') last.html += part.html
      else parts.push(part)
    }
    return parts
  }

  return [{ kind: options.streaming && !options.plainTalker ? 'told' : 'said', html: whole }]
}

/** Nearly all telling, and a lot of it: shown in upright letters, easier on the eye than pages of italics. */
export function isMostlyTold(parts: readonly MessagePart[]): boolean {
  const length = (kind: MessagePart['kind']): number => parts.filter((part) => part.kind === kind).reduce((sum, part) => sum + plain(part.html).length, 0)
  const told = length('told')
  return told >= LONG_TELLING && length('said') < told * LITTLE_SPEECH
}
