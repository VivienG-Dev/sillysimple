import { hexToOklch, oklchToHex, type PictureColor } from '@core/color/accent'

// The main colour of each character, for what takes their tint: the whole app on the chat
// screen (useCharacterColors), and each card of the library (December 2026 redesign, the
// "C3" mockups: a neutral page, every card in its character's colour).
// A colour is worked out once per picture (its address changes when the picture does),
// or per name for a character without one.

interface Tinted {
  id: string
  name: string
  portraitUrl?: string
  /** Someone in a story pack who is not in the library: the pack they are in. */
  packId?: string
}

const known = new Map<string, PictureColor | null>()
const asked = new Map<string, Promise<PictureColor | null>>()
const keyOf = (character: Tinted): string => character.portraitUrl ?? `name:${character.name}`

const colorOf = (character: Tinted): Promise<PictureColor | null> =>
  character.packId ? window.api.packs.color(character.packId, character.id) : window.api.characters.color(character.id)

/** The main colour of a character's picture; without a picture, or with a grey one, that of its initials tile. */
export async function pictureColorOf(character: Tinted): Promise<PictureColor | null> {
  const key = keyOf(character)
  if (known.has(key)) return known.get(key) ?? null
  let pending = asked.get(key)
  if (!pending) {
    pending = (async () => {
      let color = character.portraitUrl ? await colorOf(character).catch(() => null) : null
      if (!color) {
        const tile = hexToOklch(avatarColors(character.name).fg)
        color = { hue: tile.h, chroma: tile.c }
      }
      known.set(key, color)
      asked.delete(key)
      return color
    })()
    asked.set(key, pending)
  }
  return pending
}

/**
 * The colours of a library card in the character's hue: a dark card, its edge, its name.
 * The same lightness whatever the hue, so the text keeps its contrast on every card
 * (name about 11:1, tagline about 7:1 on the card). A muted picture gives a quieter card.
 */
export function cardTint(color: PictureColor): Record<string, string> {
  const strength = Math.min(1, Math.max(0.5, color.chroma / 0.12))
  const h = color.hue
  return {
    '--card-bg': oklchToHex({ l: 0.235, c: 0.035 * strength, h }),
    '--card-line': oklchToHex({ l: 0.31, c: 0.04 * strength, h }),
    '--card-line-hover': oklchToHex({ l: 0.42, c: 0.06 * strength, h }),
    '--card-name': oklchToHex({ l: 0.87, c: 0.085 * strength, h }),
    '--card-text': oklchToHex({ l: 0.75, c: 0.03 * strength, h }),
  }
}

/**
 * The tint of each character's card, keyed by id, filled in as the colours arrive.
 * Empty when "Colours from the character" is turned off in Appearance.
 */
export function useCardTints(characters: () => Tinted[]): (id: string) => Record<string, string> | undefined {
  const settingsStore = useSettingsStore()
  const tints = shallowRef<Record<string, Record<string, string>>>({})
  let latest = 0
  watch(
    () =>
      settingsStore.appearance.characterColors
        ? characters().map((character) => ({ id: character.id, name: character.name, portraitUrl: character.portraitUrl, packId: character.packId }))
        : [],
    async (list) => {
      const mine = ++latest
      const pairs = await Promise.all(list.map(async (character) => [character.id, await pictureColorOf(character)] as const))
      if (mine !== latest) return
      tints.value = Object.fromEntries(pairs.flatMap(([id, color]) => (color ? [[id, cardTint(color)]] : [])))
    },
    { immediate: true, deep: true },
  )
  return (id) => tints.value[id]
}
