import { randomBytes } from 'node:crypto'
import { firstInZip } from './picture'

// What NovelAI is asked, and how. It publishes no guide to this part of its API: the
// shape of the requests is the one open source clients use (SillyTavern, novelai-sdk
// 0.16 for the reference picture), read in December 2026.

/** V4.5: free of Anlas with Opus at this size and these steps, and it takes a reference picture. */
export const MODEL = 'nai-diffusion-4-5-full'
export const SIZE = { width: 832, height: 1216 }
export const STEPS = 28
/** The frame a reference picture is sent in. */
export const REFERENCE_SIZE = { width: 1024, height: 1536 }
/** In Anlas, as the open source clients work it out: a picture without Opus, and what a reference adds, Opus or not. */
export const COST = { picture: 20, reference: 5 }

const ADDRESS = process.env['NOVELAI_ADDRESS'] || 'https://image.novelai.net'
const TIMEOUT_MS = 120_000

export interface Account {
  opus: boolean
  anlas: number
}

export interface Order {
  prompt: string
  avoid: string
  seed: number
  /** A PNG of REFERENCE_SIZE: the character and art style to follow. */
  reference?: Buffer
}

export async function readAccount(token: string): Promise<Account> {
  const response = await call('/user/subscription', token)
  const account = (await response.json()) as {
    tier?: number
    active?: boolean
    trainingStepsLeft?: { fixedTrainingStepsLeft?: number; purchasedTrainingSteps?: number }
  }
  const left = account.trainingStepsLeft
  return {
    opus: account.active === true && account.tier === 3,
    anlas: (left?.fixedTrainingStepsLeft ?? 0) + (left?.purchasedTrainingSteps ?? 0),
  }
}

export async function drawPicture(token: string, order: Order): Promise<Buffer> {
  const caption = (text: string): object => ({ base_caption: text, char_captions: [] })
  const body = {
    action: 'generate',
    input: order.prompt,
    model: MODEL,
    parameters: {
      params_version: 3,
      ...SIZE,
      steps: STEPS,
      scale: 5,
      cfg_rescale: 0,
      sampler: 'k_euler_ancestral',
      noise_schedule: 'karras',
      seed: order.seed,
      n_samples: 1,
      image_format: 'png',
      legacy: false,
      legacy_uc: false,
      legacy_v3_extend: false,
      add_original_image: false,
      dynamic_thresholding: false,
      prefer_brownian: true,
      deliberate_euler_ancestral_bug: false,
      use_coords: false,
      characterPrompts: [],
      negative_prompt: order.avoid,
      v4_prompt: { caption: caption(order.prompt), use_coords: false, use_order: true },
      v4_negative_prompt: { caption: caption(order.avoid), legacy_uc: false },
      ...(order.reference && {
        // The picture is a part of the form of its own; here is only its name.
        director_reference_images_cached: [{ cache_secret_key: randomBytes(32).toString('hex'), data: 'director_ref_0' }],
        director_reference_descriptions: [{ caption: caption('character&style'), legacy_uc: false }],
        director_reference_information_extracted: [1],
        director_reference_strength_values: [1],
        // 0 is the most faithful.
        director_reference_secondary_strength_values: [0],
      }),
    },
  }
  const form = new FormData()
  if (order.reference) form.set('director_ref_0', new Blob([new Uint8Array(order.reference)], { type: 'image/png' }), 'blob')
  form.set('request', new Blob([JSON.stringify(body)], { type: 'application/json' }), 'blob')
  const response = await call('/ai/generate-image', token, form)
  return firstInZip(Buffer.from(await response.arrayBuffer()))
}

async function call(path: string, token: string, form?: FormData): Promise<Response> {
  const response = await fetch(`${ADDRESS}${path}`, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}` },
    ...(form && { body: form }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.ok) return response
  const said = (await response.text().catch(() => '')).slice(0, 400)
  if (response.status === 401) throw new Error('NovelAI refused the token. Make a new one in the settings of your account, and give it again.')
  if (response.status === 402) throw new Error('NovelAI says this needs a subscription or more Anlas.')
  if (response.status === 429) throw new Error('NovelAI is already drawing for this account, or was asked too often. Wait a minute and run this again.')
  throw new Error(`NovelAI answered ${response.status}: ${said}`)
}
