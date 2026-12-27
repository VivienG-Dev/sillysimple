import { randomBytes } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { NOVELAI } from '@shared/providers'
import type { PictureAccount, PictureModel } from '@shared/types'

// Asking NovelAI for a picture. NovelAI publishes no guide to this part of its API: the
// shape of the requests is the one open source clients use (SillyTavern, novelai-sdk
// 0.16), tried with a real account in December 2026 (pnpm image:lab).

const MODELS: Record<PictureModel, string> = {
  curated: 'nai-diffusion-4-5-curated',
  full: 'nai-diffusion-4-5-full',
}
export const PICTURE_SIZE = { width: 832, height: 1216 }
/** The frame the character's picture is sent in. */
export const REFERENCE_SIZE = { width: 1024, height: 1536 }
/** With this many or fewer, a picture of PICTURE_SIZE is part of the Opus subscription. */
const STEPS = 28
const TIMEOUT_MS = 120_000
const OPUS = 3

/** An error whose message is meant for the user. */
export class PictureError extends Error {}

export async function readAccount(token: string): Promise<PictureAccount> {
  const response = await call('/user/subscription', token, 20_000)
  const account = (await response.json()) as {
    tier?: number
    active?: boolean
    trainingStepsLeft?: { fixedTrainingStepsLeft?: number; purchasedTrainingSteps?: number }
  }
  const left = account.trainingStepsLeft
  return {
    opus: account.active === true && account.tier === OPUS,
    anlas: (left?.fixedTrainingStepsLeft ?? 0) + (left?.purchasedTrainingSteps ?? 0),
  }
}

/** Returns a PNG. `reference`: a PNG of REFERENCE_SIZE, the character and art style to follow. */
export async function drawPicture(
  token: string,
  order: { model: PictureModel; prompt: string; avoid: string; seed: number; reference?: Buffer },
): Promise<Buffer> {
  const caption = (text: string): object => ({ base_caption: text, char_captions: [] })
  const body = {
    action: 'generate',
    input: order.prompt,
    model: MODELS[order.model],
    parameters: {
      params_version: 3,
      ...PICTURE_SIZE,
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
        // Follow the card's drawing style as well as the character's features.
        // https://docs.novelai.net/en/image/precisereference/
        director_reference_descriptions: [{ caption: caption('character&style'), legacy_uc: false }],
        director_reference_information_extracted: [1],
        director_reference_strength_values: [1],
        director_reference_secondary_strength_values: [0], // The most faithful.
      }),
    },
  }
  const form = new FormData()
  if (order.reference) form.set('director_ref_0', new Blob([new Uint8Array(order.reference)], { type: 'image/png' }), 'blob')
  form.set('request', new Blob([JSON.stringify(body)], { type: 'application/json' }), 'blob')
  const response = await call('/ai/generate-image', token, TIMEOUT_MS, form)
  return firstInZip(Buffer.from(await response.arrayBuffer()))
}

async function call(path: string, token: string, timeout: number, form?: FormData): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${NOVELAI.baseUrl}${path}`, {
      method: form ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}` },
      ...(form && { body: form }),
      signal: AbortSignal.timeout(timeout),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') throw new PictureError('NovelAI took too long to answer. Try again in a moment.')
    throw new PictureError('NovelAI could not be reached. Check your internet connection.')
  }
  if (response.ok) return response
  throw new PictureError(describe(response.status, await response.text().catch(() => '')))
}

function describe(status: number, answer: string): string {
  if (status === 401) return 'NovelAI refused the token. A new token replaces the one before: use the last one you made.'
  if (status === 402) return 'NovelAI says this needs a subscription, or more Anlas than you have.'
  if (status === 429) return 'NovelAI is already drawing for your account. Wait a few seconds, then try again.'
  if (status >= 500) return 'NovelAI has a problem on its side. Try again in a moment.'
  let said = ''
  try {
    const parsed = JSON.parse(answer) as { message?: unknown }
    if (typeof parsed.message === 'string') said = parsed.message.slice(0, 200)
  } catch {
    // Not JSON: the status will do.
  }
  return `NovelAI refused this picture (${status})${said ? `: ${said}` : '.'}`
}

/** The first file of a zip: NovelAI answers with one, the picture alone in it. */
export function firstInZip(zip: Buffer): Buffer {
  try {
    const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    if (end < 0) throw new Error('not a zip')
    const entry = zip.readUInt32LE(end + 16)
    const method = zip.readUInt16LE(entry + 10)
    const size = zip.readUInt32LE(entry + 20)
    const local = zip.readUInt32LE(entry + 42)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const data = zip.subarray(start, start + size)
    return method === 0 ? Buffer.from(data) : inflateRawSync(data)
  } catch {
    throw new PictureError('NovelAI answered with something that is not a picture.')
  }
}
