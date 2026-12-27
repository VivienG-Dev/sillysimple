import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { it } from 'vitest'
import { COST, MODEL, REFERENCE_SIZE, drawPicture, readAccount } from './novelai'
import { fitInFrame, readPng, writePng } from './picture'
import { writePage, type Drawn } from './page'

// Does NovelAI draw the character of a card so that one recognizes them, and how long
// does it take? Run with `pnpm image:lab`, with a token of your NovelAI account:
//
//   read -s NOVELAI_TOKEN && export NOVELAI_TOKEN     paste it: nothing shows. Then Enter.
//   pnpm image:lab
//
// Three scenes are drawn in three ways, with the same seed for a scene:
//
//   words     the character's look, written as tags
//   picture   the card's picture, given as a reference
//   both      the two together
//
// lab/out/image/index.html shows them side by side with the card. The token is written nowhere.
//
//   IMAGE_LAB_CARD=~/a-card.png   another card. Its look is not known here: only "picture" is
//   IMAGE_LAB_LOOK="…"            drawn, unless its tags are given too (hair, eyes; not the clothes)
//   IMAGE_LAB_WHO=1boy            who is on it (1girl when nothing is said)
//   IMAGE_LAB_SPEND=1             go on without Opus, when every picture costs Anlas

const OUT = resolve('lab/out/image')
const PAUSE_MS = Number(process.env['IMAGE_LAB_PAUSE_MS'] ?? 2000)

const AYAKA = resolve('scenarios/ayaka.png')
const AYAKA_LOOK = 'very long hair, blue hair, green eyes, black headphones'
const AYAKA_CLOTHES = 'white collared shirt, short sleeves, black necktie, black pleated skirt'

const SCENES = [
  { id: 'cafe', what: 'Sitting in a café, seen from the waist up', tags: 'upper body, sitting, cafe, indoors, holding cup, looking at viewer, smile, window, daylight', usualClothes: true, seed: 1101 },
  { id: 'rain', what: 'Walking in the rain at night, whole body', tags: 'full body, walking, holding umbrella, rain, night, street, city lights, looking to the side', usualClothes: true, seed: 2202 },
  { id: 'coat', what: 'Other clothes: a winter coat in the snow', tags: 'cowboy shot, winter coat, red scarf, snow, forest, looking up, surprised, open mouth', usualClothes: false, seed: 3303 },
]
const QUALITY = 'very aesthetic, masterpiece, no text'
const AVOID = 'lowres, worst quality, bad quality, jpeg artifacts, bad anatomy, bad hands, multiple views, text, watermark, signature'

const say = (line = ''): void => console.log(line)

it('draws the character of a card with NovelAI', async () => {
  const token = process.env['NOVELAI_TOKEN']?.trim()
  if (!token) throw new Error('No token. Type: read -s NOVELAI_TOKEN && export NOVELAI_TOKEN   paste the token of your NovelAI account, press Enter, then run this again.')

  const card = process.env['IMAGE_LAB_CARD'] ? resolve(process.env['IMAGE_LAB_CARD']) : AYAKA
  const look = process.env['IMAGE_LAB_LOOK'] || (card === AYAKA ? AYAKA_LOOK : '')
  const clothes = card === AYAKA && !process.env['IMAGE_LAB_LOOK'] ? AYAKA_CLOTHES : ''
  const who = process.env['IMAGE_LAB_WHO'] || '1girl'
  const reference = writePng(fitInFrame(readPng(readFileSync(card)), REFERENCE_SIZE.width, REFERENCE_SIZE.height))
  const ways = look ? (['words', 'picture', 'both'] as const) : (['picture'] as const)

  const before = await readAccount(token)
  const pictures = SCENES.length * ways.length
  const referred = SCENES.length * ways.filter((way) => way !== 'words').length
  const cost = referred * COST.reference + (before.opus ? 0 : pictures * COST.picture)
  say(`\nCard: ${basename(card)}. Model: ${MODEL}`)
  say(`Your account: ${before.opus ? 'Opus' : 'not Opus'}, ${before.anlas} Anlas. This trial: ${pictures} pictures, about ${cost} Anlas.`)
  if (before.anlas < cost) throw new Error('Not enough Anlas for this trial. Nothing was drawn.')
  if (!before.opus && process.env['IMAGE_LAB_SPEND'] !== '1') throw new Error('Without Opus every picture costs Anlas. Nothing was drawn. To go on: IMAGE_LAB_SPEND=1 pnpm image:lab')

  mkdirSync(OUT, { recursive: true })
  writeFileSync(resolve(OUT, 'card.png'), reference)
  const drawn: Drawn[] = []
  const save = (spent?: number): void => writeFileSync(resolve(OUT, 'index.html'), writePage({ card: basename(card), model: MODEL, ways: [...ways], scenes: SCENES, drawn, spent }), 'utf8')
  for (const scene of SCENES) {
    for (const way of ways) {
      const words = way === 'picture' ? [] : [look, scene.usualClothes ? clothes : '']
      const prompt = [who, 'solo', ...words, scene.tags, QUALITY].filter(Boolean).join(', ')
      if (drawn.length) await new Promise((done) => setTimeout(done, PAUSE_MS))
      const started = Date.now()
      const picture = await drawPicture(token, { prompt, avoid: AVOID, seed: scene.seed, ...(way !== 'words' && { reference }) })
      const seconds = (Date.now() - started) / 1000
      const file = `${scene.id}-${way}.png`
      writeFileSync(resolve(OUT, file), picture)
      drawn.push({ scene: scene.id, way, file, seconds, prompt })
      save() // After each one: a trial that stops half way keeps what it drew.
      say(`  ${scene.id}, ${way}: ${seconds.toFixed(1)} s`)
    }
  }

  const spent = before.anlas - (await readAccount(token)).anlas
  save(spent)
  const average = drawn.reduce((sum, { seconds }) => sum + seconds, 0) / drawn.length
  say(`\n${average.toFixed(1)} s a picture. Anlas spent: ${spent}.`)
  say(`To look at: open ${resolve(OUT, 'index.html')}`)
})
