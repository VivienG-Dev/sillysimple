// Who answers first in a chat with several characters. It used to be the first of the list,
// always, even when the user had just asked the second one something (Vivien, 22 December).
//
// - Someone the message speaks to ("Poppy, what do you think?") answers first; then those it
//   only mentions ("I look at Maren"). People write fast, without commas: "right Poppy?".
// - Nobody named: whoever spoke last, since that is most often who one is answering. The
//   others follow in their usual order from there, so the turns go round by themselves.

export interface Speaker {
  id: string
  name: string
}

/** Words of a name nobody is called by on their own. */
const TITLES = new Set(['the', 'of', 'and', 'captain', 'commodore', 'professor', 'doctor', 'dr', 'mr', 'mrs', 'ms', 'miss', 'sir', 'lady', 'lord', 'king', 'queen', 'prince', 'princess', 'master', 'madam', 'version', 'le', 'la', 'les', 'de', 'du', 'des', 'et', 'van', 'von'])

/** Said right before a name when speaking to someone, by people who leave the comma out: "right Yumi?" */
const LEADS =
  /(?:^|[^\p{L}])(?:hey|hi|hello|ok|okay|yes|yeah|no|well|so|right|sure|please|thanks|thank you|sorry|you|know|eh|huh|come on|dear|my|good morning|good night|et toi|toi|vous|salut|bonjour|bonsoir|dis|oui|non|hein|merci|pardon|désolé|désolée|ma|mon)\s+$/iu

/** Told around the words: who they are said to. "he asked Yumi", "Dean said to Yumi". */
const TOLD_TO =
  /(?:^|[^\p{L}])(?:(?:ask|tell|answer)(?:s|ed|ing)?|told|(?:say|said|speak|spoke|talk|whisper|turn|reply|replie|smile|nod|shout)(?:s|d|ed|ing)?\s+(?:back\s+)?(?:to|at)|(?:demande|dit|répond|parle|murmure|chuchote|sourit)\s+à)\s+$/iu

/** How a name is used, the clearest sign of being spoken to first. */
const CALLED = 0
const SAID = 1
const TOLD = 2

/**
 * The ids of the characters `text` names, the one it most likely speaks to first: called by
 * their name, then named in what is said aloud, then in what is told around it. In what is
 * told, the last one counts most: "I look at Maren, then at Poppy" ends facing Poppy.
 */
export function namedIn(text: string, speakers: readonly Speaker[]): string[] {
  const words = (name: string): string[] => name.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []
  const found: { id: string; use: number; rank: number }[] = []
  for (const { id, name } of speakers) {
    const others = speakers.filter((other) => other.id !== id).flatMap((other) => words(other.name.toLowerCase()))
    // A word two of them share says nothing about which one is meant.
    const shared = new Set(others)
    const own = words(name).filter((word) => word.length > 1 && !TITLES.has(word.toLowerCase()) && !shared.has(word.toLowerCase()))
    const calls = [...new Set([name.trim(), ...own])].filter(Boolean)
    const places = calls.flatMap((call) =>
      [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${call.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'))].map((match) => {
        const before = text.slice(0, match.index)
        const said = isSaid(text, match.index)
        // "what do you think of Camille Yumi?": the last of two names in a row is the one asked.
        const follows = others.some((other) => !TITLES.has(other) && before.trimEnd().toLowerCase().endsWith(other)) && ENDS.test(text.slice(match.index + match[0].length))
        const called = isCall(text, match.index, match.index + match[0].length) || follows || (!said && TOLD_TO.test(before))
        const use = called ? CALLED : said ? SAID : TOLD
        return { use, rank: use === TOLD ? -match.index : match.index }
      }),
    )
    const [best] = places.sort(byUse)
    if (best) found.push({ id, ...best })
  }
  return found.sort(byUse).map((item) => item.id)
}

const byUse = (a: { use: number; rank: number }, b: { use: number; rank: number }): number => a.use - b.use || a.rank - b.rank

/** What comes after a name that ends what is said. The rest of a longer name may: the card says "Yumi", the message "Yumi Mogari". */
const ENDS = /^(?:\s+\p{Lu}[\p{L}'’-]*)*\s*(?:$|[\n,.;:!?…"“”«»*)~])/u

/** Whether the name from `start` to `end` is said to someone ("Poppy, …", "right Poppy?") rather than about them. */
function isCall(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start)
  const after = ENDS.test(text.slice(end))
  return after && (/(?:^|[\n,.;:!?…"“”«»*(~])\s*$/.test(before) || LEADS.test(before))
}

/** Whether `at` is in words said aloud. A message with no quotes is all said, but for what is between asterisks. */
function isSaid(text: string, at: number): boolean {
  const before = text.slice(0, at)
  const count = (marks: RegExp): number => before.match(marks)?.length ?? 0
  if (/["“«]/.test(text)) return count(/"/g) % 2 === 1 || count(/[“«]/g) > count(/[”»]/g)
  return count(/\*/g) % 2 === 0
}

/**
 * The order in which `speakers` answer. `text`: what the user just wrote; without any
 * ("More…"), whoever spoke last lets the others speak first.
 */
export function speakingOrder(speakers: readonly Speaker[], lastId: string | null, text = ''): string[] {
  const ids = speakers.map((speaker) => speaker.id)
  const last = ids.indexOf(lastId ?? '')
  const from = last === -1 ? 0 : text.trim() ? last : last + 1
  const round = [...ids.slice(from), ...ids.slice(0, from)]
  const named = namedIn(text, speakers)
  return [...named, ...round.filter((id) => !named.includes(id))]
}
