import { OPENROUTER_IMAGES } from '@shared/providers'
import type { PictureImageModel } from '@shared/types'

// OpenRouter's dedicated Images API. Capabilities and prices come from the live catalog;
// chat models and image-only utilities are not useful for drawing a new scene.
// https://openrouter.ai/docs/guides/overview/multimodal/image-generation

type ObjectValue = Record<string, unknown>
const object = (value: unknown): ObjectValue => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const number = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
const values = (value: unknown): string[] => list(object(value).values).filter((entry): entry is string => typeof entry === 'string')
const MAX_IMAGE_BYTES = 30 * 1024 * 1024
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/

export interface OpenRouterPicturePlan {
  model: string
  provider: string | null
  parameters: Record<string, string | number>
  costUsd: number | null
  detail: string
  minReferenceEdge: number
  maxReferencePixels: number | null
}

/** Models that take both a written scene and an avatar, and can output a raster image. */
export function readImageModels(answer: unknown): PictureImageModel[] {
  return list(object(answer).data).flatMap((raw): PictureImageModel[] => {
    const model = object(raw)
    const architecture = object(model.architecture)
    const parameters = object(model.supported_parameters)
    const formats = values(parameters.output_format)
    if (typeof model.id !== 'string' || !MODEL_ID.test(model.id)
      || !list(architecture.input_modalities).includes('text') || !list(architecture.input_modalities).includes('image')
      || !list(architecture.output_modalities).includes('image') || !acceptsReference(parameters, true)
      || (formats.length > 0 && !formats.some((format) => ['png', 'jpeg', 'webp'].includes(format)))) return []
    return [{ id: model.id, name: typeof model.name === 'string' ? model.name : model.id }]
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export async function listImageModels(): Promise<PictureImageModel[]> {
  const models = readImageModels(await call('/images/models'))
  if (!models.length) throw new Error('OpenRouter did not list any image models that accept an avatar. Try again later.')
  return models
}

/** Checks the key and reports the smallest known account/key budget, without generating. */
export async function readImageBudget(token: string): Promise<number | null> {
  const key = object(object(await call('/key', token)).data)
  const limits = [number(key.limit_remaining), number(object(key.effective_budget).remaining_usd)]
  // Some restricted keys cannot see the account's credits. Their own budget still helps.
  const credits = await call('/credits', token).catch(() => null)
  const creditData = object(object(credits).data)
  const total = number(creditData.total_credits)
  const used = number(creditData.total_usage)
  if (total !== null && used !== null) limits.push(total - used)
  const known = limits.filter((value): value is number => value !== null)
  return known.length ? Math.max(0, Math.min(...known)) : null
}

function acceptsReference(parameters: ObjectValue, withCard: boolean): boolean {
  const references = object(parameters.input_references)
  const min = number(references.min) ?? 0
  const max = number(references.max) ?? 0
  return withCard ? min <= 1 && max >= 1 : min === 0
}

/** The same configuration is used for the price preview and generation. */
export function readImagePlan(answer: unknown, model: string, withCard: boolean): OpenRouterPicturePlan {
  const candidates = list(object(answer).endpoints).flatMap((raw): OpenRouterPicturePlan[] => {
    const endpoint = object(raw)
    const supported = object(endpoint.supported_parameters)
    if (!acceptsReference(supported, withCard)) return []
    const parameters: OpenRouterPicturePlan['parameters'] = {}
    const formats = values(supported.output_format)
    if (formats.length) {
      const format = ['png', 'jpeg', 'webp'].find((format) => formats.includes(format))
      if (!format) return []
      parameters.output_format = format
    }
    const resolutions = values(supported.resolution)
    if (resolutions.length) parameters.resolution = ['1K', '2K', '512'].find((size) => resolutions.includes(size)) ?? resolutions[0]!
    const ratios = values(supported.aspect_ratio)
    if (ratios.length) parameters.aspect_ratio = ['2:3', '3:4', '4:5', '1:1'].find((ratio) => ratios.includes(ratio)) ?? ratios[0]!
    const qualities = values(supported.quality)
    if (qualities.includes('medium')) parameters.quality = 'medium'
    if (supported.n) parameters.n = 1
    const pricing = list(endpoint.pricing).map(object)
    let fixed = pricing.length > 0
    let outputPrice = false
    let cost = 0
    for (const price of pricing) {
      const amount = number(price.cost_usd)
      if (amount === null || amount < 0) { fixed = false; continue }
      // Resolution tiers must agree with the actual configuration, not the cheapest tier.
      if (typeof price.variant === 'string' && price.variant.toLowerCase() !== String(parameters.resolution ?? '').toLowerCase()) {
        if (!/^\d+(?:\.\d+)?k$/i.test(price.variant)) fixed = false
        continue
      }
      if (price.billable === 'output_image') outputPrice = true
      if (amount === 0) continue
      if (price.unit !== 'image') { fixed = false; continue }
      if (price.billable === 'output_image') cost += amount
      else if (price.billable === 'input_image' || price.billable === 'input_reference') cost += withCard ? amount : 0
      else fixed = false
    }
    const provider = typeof endpoint.provider_tag === 'string' && endpoint.provider_tag ? endpoint.provider_tag : null
    const refs = object(supported.input_references)
    const costUsd = fixed && outputPrice && provider ? cost : null
    const providerName = typeof endpoint.provider_name === 'string' ? endpoint.provider_name : 'OpenRouter'
    return [{
      model, provider, parameters, costUsd,
      detail: costUsd === null ? `${providerName}: variable price. Check the model's rates before drawing.` : `${providerName} · ${parameters.resolution ?? 'standard size'} · avatar cost included`,
      minReferenceEdge: Math.max(1, number(refs.min_edge) ?? 1),
      maxReferencePixels: number(refs.max_pixels),
    }]
  })
  candidates.sort((a, b) => (a.costUsd ?? Infinity) - (b.costUsd ?? Infinity))
  const plan = candidates[0]
  if (!plan) throw new Error(withCard
    ? 'This model cannot use the avatar with the available providers. Choose another model in Settings > Pictures.'
    : 'This model needs an avatar, or is no longer available. Add a picture to the card or choose another model in Settings > Pictures.')
  return plan
}

export async function planImage(model: string, withCard: boolean): Promise<OpenRouterPicturePlan> {
  if (!MODEL_ID.test(model)) throw new Error('Choose an OpenRouter image model in Settings > Pictures.')
  return readImagePlan(await call(`/images/models/${model}/endpoints`), model, withCard)
}

export async function drawOpenRouterPicture(token: string, order: { plan: OpenRouterPicturePlan; prompt: string; reference?: Buffer }): Promise<{ image: Buffer; costUsd?: number }> {
  const { plan } = order
  const answer = object(await call('/images', token, {
    model: plan.model,
    prompt: order.prompt,
    ...plan.parameters,
    response_format: 'b64_json',
    provider: { require_parameters: true, ...(plan.provider && { only: [plan.provider], allow_fallbacks: false }) },
    ...(order.reference && { input_references: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${order.reference.toString('base64')}` } }] }),
  }))
  const first = object(list(answer.data)[0])
  const data = first.b64_json
  if (typeof data !== 'string' || !data || data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new Error('OpenRouter did not return usable image bytes. Check its Activity page before retrying; the request may have been charged.')
  }
  const image = Buffer.from(data, 'base64')
  const costUsd = number(object(answer.usage).cost)
  return { image, ...(costUsd !== null && costUsd >= 0 && { costUsd }) }
}

async function call(path: string, token?: string, body?: ObjectValue): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${OPENROUTER_IMAGES.baseUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }), 'X-Title': 'SillySimple' },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(body ? 180_000 : 20_000),
      redirect: 'error',
    })
  } catch (error) {
    const message = error instanceof Error && error.name === 'TimeoutError' ? 'OpenRouter took too long to answer.' : 'OpenRouter could not be reached.'
    throw new Error(`${message}${body ? ' Check its Activity page before retrying; the request may have been charged.' : ' Check your connection and try again.'}`)
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('OpenRouter refused access. Check the key and its permissions in Settings > Pictures.')
    if (response.status === 402) throw new Error('OpenRouter has insufficient credits or this key has reached its budget. Check your OpenRouter account.')
    if (response.status === 429) throw new Error('OpenRouter is busy or its rate limit was reached. Wait a moment and try again.')
    const answer = object(await response.json().catch(() => null))
    const message = object(answer.error).message
    const detail = typeof message === 'string' ? message.slice(0, 300) : ''
    throw new Error(`OpenRouter refused the request (${response.status})${detail ? `: ${detail}` : '.'}`)
  }
  const answer = await response.json().catch(() => { throw new Error('OpenRouter returned an unreadable response.') })
  if (object(answer).error) throw new Error('OpenRouter could not complete this request. Check its Activity page for details.')
  return answer
}
