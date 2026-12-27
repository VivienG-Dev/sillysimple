import { NANOGPT_IMAGES } from '@shared/providers'
import type { PictureImageModel } from '@shared/types'

// NanoGPT's Images API. As with OpenRouter, models and prices come from the live catalog.
// Its answers look alike but are not the same: a model's prices are at an address the
// catalog gives, a price names its `resolution`, and no provider can be asked for.
// https://docs.nano-gpt.com/api-reference/image-generation

type ObjectValue = Record<string, unknown>
const object = (value: unknown): ObjectValue => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const number = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
const values = (value: unknown): string[] => list(object(value).values).filter((entry): entry is string => typeof entry === 'string')
const same = (a: unknown, b: unknown): boolean => String(a).toLowerCase() === String(b).toLowerCase()

const MAX_IMAGE_BYTES = 30 * 1024 * 1024
const CATALOG = '/v1/images/models'
const CHARGED = ' Check your NanoGPT usage before retrying; the request may have been charged.'

export interface NanoGptPicturePlan {
  model: string
  parameters: Record<string, string | number>
  /** Null when the price depends on what is drawn, or could not be worked out. */
  costUsd: number | null
  detail: string
}

/** Models that draw from a written scene and accept an avatar. NanoGPT says itself which are uncensored. */
export function readNanoGptModels(answer: unknown): PictureImageModel[] {
  return list(object(answer).data).flatMap((raw): PictureImageModel[] => {
    const model = object(raw)
    const can = object(model.capabilities)
    if (typeof model.id !== 'string' || !model.id || can.image_generation !== true || can.image_to_image !== true) return []
    return [{
      id: model.id,
      name: typeof model.name === 'string' && model.name ? model.name : model.id,
      ...(can.nsfw === true && { uncensored: true }),
    }]
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export async function listNanoGptModels(): Promise<PictureImageModel[]> {
  const models = readNanoGptModels(await call(CATALOG))
  if (!models.length) throw new Error('NanoGPT did not list any image models that accept an avatar. Try again later.')
  return models
}

/** Checks the key and reads what is left on the account, without drawing. */
export async function readNanoGptBalance(token: string): Promise<number> {
  const balance = number(object(await call('/check-balance', token, {})).usd_balance)
  if (balance === null) throw new Error('NanoGPT did not say what is left on this account. Check the key and try again.')
  return balance
}

/** The size, the number of pictures and their price, for one model. Used for the preview and to draw. */
export function readNanoGptPlan(answer: unknown, model: string, withCard: boolean): NanoGptPicturePlan {
  const endpoint = object(list(object(answer).endpoints)[0])
  const supported = object(endpoint.supported_parameters)
  const parameters: NanoGptPicturePlan['parameters'] = {}

  const resolutions = values(supported.resolution)
  if (resolutions.length) {
    parameters.resolution = resolutions.find((size) => same(size, '1k')) ?? resolutions.find(isPortrait)
      ?? resolutions.find((size) => same(size, object(supported.resolution).default)) ?? resolutions[0]!
  }
  const ratios = values(supported.aspect_ratio)
  if (ratios.length) parameters.aspect_ratio = ['2:3', '3:4', '4:5', '1:1'].find((ratio) => ratios.includes(ratio)) ?? ratios[0]!
  if (values(supported.quality).includes('medium')) parameters.quality = 'medium'
  const format = ['png', 'jpeg', 'webp'].find((name) => values(supported.output_format).includes(name))
  if (format) parameters.output_format = format
  if (supported.n) parameters.n = 1

  const costUsd = priceOf(list(endpoint.pricing).map(object), parameters, withCard)
  return {
    model, parameters, costUsd,
    detail: costUsd === null
      ? 'NanoGPT: variable price. Check the model\'s rates before drawing.'
      : `NanoGPT · ${parameters.resolution ?? 'standard size'}`,
  }
}

/** A price is only given when it is certain: one price per picture, for the size that is asked. */
function priceOf(pricing: ObjectValue[], parameters: NanoGptPicturePlan['parameters'], withCard: boolean): number | null {
  const applies = pricing.filter((price) =>
    (['resolution', 'quality'] as const).every((key) => price[key] == null || parameters[key] === undefined || same(price[key], parameters[key])))
  let output: number | null = null
  let extra = 0
  for (const price of applies) {
    const amount = number(price.cost_usd)
    if (amount === null || amount < 0) return null
    if (price.billable === 'output_image') {
      if (price.unit !== 'image' || output !== null) return null
      output = amount
    } else if (amount === 0) {
      continue
    } else if (price.unit === 'image' && (price.billable === 'input_image' || price.billable === 'input_reference')) {
      if (withCard) extra += amount
    } else {
      return null
    }
  }
  return output === null ? null : output + extra
}

/** "832x1216", of a size that is not needlessly large. */
function isPortrait(size: string): boolean {
  const [, width, height] = /^(\d+)\s*[x*×]\s*(\d+)$/i.exec(size) ?? []
  return Number(height) > Number(width) && Number(width) * Number(height) <= 2_000_000
}

export async function planNanoGptImage(model: string, withCard: boolean): Promise<NanoGptPicturePlan> {
  if (!model) throw new Error('Choose a NanoGPT image model in Settings > Pictures.')
  // NanoGPT does not say which models cannot do without a picture, but their names do ("vidu-q2-reference").
  if (!withCard && /(^|[/-])reference($|[/-])/.test(model)) throw new Error('This model needs an avatar. Add a picture to the card or choose another model in Settings > Pictures.')
  const found = list(object(await call(CATALOG)).data).map(object).find((entry) => entry.id === model)
  if (!found) throw new Error('This NanoGPT model is no longer available. Choose another one in Settings > Pictures.')
  // The ids hold slashes, so the catalog gives the address. Only its path is used: never another site.
  const path = new URL(String(found.endpoints ?? ''), NANOGPT_IMAGES.baseUrl).pathname.replace(/^\/api/, '')
  if (!path.startsWith(`${CATALOG}/`)) throw new Error('NanoGPT did not give the price of this model. Choose another one in Settings > Pictures.')
  return readNanoGptPlan(await call(path), model, withCard)
}

export async function drawNanoGptPicture(
  token: string,
  order: { plan: NanoGptPicturePlan; prompt: string; reference?: { bytes: Buffer; mime: string } },
): Promise<{ image: Buffer; costUsd?: number }> {
  const { plan, reference } = order
  const answer = object(await call('/v1/images', token, {
    model: plan.model,
    prompt: order.prompt,
    ...plan.parameters,
    ...(reference && { input_references: [`data:${reference.mime};base64,${reference.bytes.toString('base64')}`] }),
  }))
  const first = object(list(answer.data)[0])
  const image = typeof first.b64_json === 'string' ? decode(first.b64_json) : await download(first.url)
  if (!image?.length) throw new Error(`NanoGPT did not return a usable picture.${CHARGED}`)
  const costUsd = number(answer.cost)
  return { image, ...(costUsd !== null && costUsd >= 0 && { costUsd }) }
}

function decode(data: string): Buffer | null {
  if (data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null
  return Buffer.from(data, 'base64')
}

/** The picture can also come as a link that lasts an hour. The key is not sent there. */
async function download(url: unknown): Promise<Buffer | null> {
  if (typeof url !== 'string') return null
  const inline = /^data:image\/[a-z+.-]+;base64,(.*)$/s.exec(url)
  if (inline) return decode(inline[1]!)
  if (!url.startsWith('https://')) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    return bytes.length <= MAX_IMAGE_BYTES ? bytes : null
  } catch {
    return null
  }
}

async function call(path: string, token?: string, body?: ObjectValue): Promise<unknown> {
  const drawing = path === '/v1/images'
  let response: Response
  try {
    response = await fetch(`${NANOGPT_IMAGES.baseUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(token && { 'x-api-key': token }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(drawing ? 240_000 : 20_000),
      redirect: 'error',
    })
  } catch (error) {
    const message = error instanceof Error && error.name === 'TimeoutError' ? 'NanoGPT took too long to answer.' : 'NanoGPT could not be reached.'
    throw new Error(`${message}${drawing ? CHARGED : ' Check your connection and try again.'}`)
  }
  if (!response.ok) {
    const error = object(await response.json().catch(() => null)).error
    if (response.status === 401) throw new Error('NanoGPT refused the key. Check it in Settings > Pictures.')
    if (response.status === 402) throw new Error('There is not enough left on your NanoGPT account for this.')
    if (response.status === 429) throw new Error('NanoGPT is busy or its rate limit was reached. Wait a moment and try again.')
    if (object(error).code === 'content_policy_violation') throw new Error('This model refused to draw that scene. Change the description, or choose another model in Settings > Pictures.')
    // Told in NanoGPT's words: a model may, for instance, not be offered in the user's country.
    const message = typeof error === 'string' ? error : object(error).message
    throw new Error(`NanoGPT refused the request (${response.status})${typeof message === 'string' && message ? `: ${message.slice(0, 300)}` : '.'}`)
  }
  const answer = await response.json().catch(() => { throw new Error(`NanoGPT returned an unreadable response.${drawing ? CHARGED : ''}`) })
  if (object(answer).error) throw new Error(`NanoGPT could not complete this request.${drawing ? CHARGED : ''}`)
  return answer
}
