import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawOpenRouterPicture, listImageModels, planImage, readImageBudget, readImageModels, readImagePlan } from './openrouterPictures'

const MODEL = 'bytedance-seed/seedream-4.5'
const supported = {
  input_references: { type: 'range', min: 0, max: 14 },
  resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
  aspect_ratio: { type: 'enum', values: ['1:1', '2:3'] },
  n: { type: 'range', min: 1, max: 10 },
}
const endpoint = {
  provider_name: 'Seed', provider_tag: 'seed', supported_parameters: supported,
  pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.04 }, { billable: 'input_image', unit: 'image', cost_usd: 0 }],
}
const model = { id: MODEL, name: 'Seedream 4.5', architecture: { input_modalities: ['text', 'image'], output_modalities: ['image'] }, supported_parameters: supported }
afterEach(() => vi.unstubAllGlobals())

describe('OpenRouter images', () => {
  it('lists only image generators with text and avatar support, not chat models or image utilities', () => {
    expect(readImageModels({ data: [
      model,
      { ...model, id: 'vendor/no-reference', supported_parameters: {} },
      { ...model, id: 'vendor/text-chat', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
      { ...model, id: 'vendor/remove-background', architecture: { input_modalities: ['image'], output_modalities: ['image'] } },
      { ...model, id: 'vendor/vector', supported_parameters: { ...supported, output_format: { values: ['svg'] } } },
      { ...model, id: '../../key' },
    ] })).toEqual([{ id: MODEL, name: 'Seedream 4.5' }])
  })

  it('fetches the catalog and prices without sending a key to public endpoints', async () => {
    const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/endpoints') ? { endpoints: [endpoint] } : { data: [model] }))
    vi.stubGlobal('fetch', fetcher)
    expect(await listImageModels()).toHaveLength(1)
    expect(await planImage(MODEL, true)).toMatchObject({ model: MODEL, provider: 'seed', costUsd: 0.04, parameters: { resolution: '1K', aspect_ratio: '2:3', n: 1 } })
    for (const [, init] of vi.mocked(fetch).mock.calls) expect(init?.headers).not.toHaveProperty('Authorization')
    await expect(planImage('../key', true)).rejects.toThrow('Choose an OpenRouter image model')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('includes paid references and chooses a provider with a known fixed price', () => {
    const paidReference = { ...endpoint, pricing: [...endpoint.pricing.slice(0, 1), { billable: 'input_reference', unit: 'image', cost_usd: 0.01 }] }
    expect(readImagePlan({ endpoints: [paidReference] }, MODEL, true).costUsd).toBeCloseTo(0.05)
    expect(readImagePlan({ endpoints: [paidReference] }, MODEL, false).costUsd).toBe(0.04)
    const cheaper = { ...endpoint, provider_tag: 'other', pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.02 }] }
    expect(readImagePlan({ endpoints: [endpoint, cheaper] }, MODEL, true).provider).toBe('other')
  })

  it('never presents variable, missing or unpinnable pricing as a fixed price', () => {
    for (const changed of [
      { pricing: [] },
      { pricing: [{ billable: 'output_image', unit: 'token', cost_usd: 0.00003 }] },
      { pricing: [{ billable: 'output_image', unit: 'megapixel', cost_usd: 0.03 }] },
      { pricing: [{ billable: 'output_image', unit: 'image', cost_usd: -1 }] },
      { provider_tag: null },
    ]) expect(readImagePlan({ endpoints: [{ ...endpoint, ...changed }] }, MODEL, true).costUsd).toBeNull()
  })

  it('uses the selected resolution tier, not a cheaper unrelated price', () => {
    const pricing = [{ billable: 'output_image', unit: 'image', variant: '1k', cost_usd: 0.02 }, { billable: 'output_image', unit: 'image', variant: '2k', cost_usd: 0.07 }]
    expect(readImagePlan({ endpoints: [{ ...endpoint, pricing, supported_parameters: { ...supported, resolution: { values: ['2K'] } } }] }, MODEL, true).costUsd).toBe(0.07)
  })

  it('rejects models requiring more references and handles avatar-required models without silently dropping it', () => {
    const requiring = (min: number, max: number) => ({ endpoints: [{ ...endpoint, supported_parameters: { ...supported, input_references: { min, max } } }] })
    expect(() => readImagePlan(requiring(2, 4), MODEL, true)).toThrow('cannot use the avatar')
    expect(() => readImagePlan(requiring(1, 1), MODEL, false)).toThrow('needs an avatar')
    expect(() => readImagePlan(requiring(0, 0), MODEL, true)).toThrow('cannot use the avatar')
  })

  it('uses the smallest known key, organization and account budget', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json({ data: url.endsWith('/key')
      ? { limit_remaining: 10, effective_budget: { remaining_usd: 4 } }
      : { total_credits: 20, total_usage: 18 } })))
    expect(await readImageBudget('secret')).toBe(2)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/credits') ? new Response('', { status: 403 }) : Response.json({ data: { limit_remaining: null } })))
    expect(await readImageBudget('secret')).toBeNull()
  })

  it.each([true, false])('sends one generation with a prose prompt and optional reference (avatar: %s)', async (withCard) => {
    const bytes = Buffer.from('fake image bytes for the transport test')
    const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: bytes.toString('base64') }], usage: { cost: 0.04 } }))
    vi.stubGlobal('fetch', fetcher)
    const plan = readImagePlan({ endpoints: [endpoint] }, MODEL, withCard)
    const result = await drawOpenRouterPicture('secret', { plan, prompt: 'A character in a blue coat sits by a window.', ...(withCard && { reference: Buffer.from('avatar pixels') }) })
    expect(result.image).toEqual(bytes)
    expect(result.costUsd).toBe(0.04)
    const [url, init] = vi.mocked(fetch).mock.calls[0]!
    expect(url).toBe('https://openrouter.ai/api/v1/images')
    const body = JSON.parse(String(init!.body))
    expect(body).toMatchObject({ model: MODEL, response_format: 'b64_json', n: 1, provider: { only: ['seed'], allow_fallbacks: false, require_parameters: true } })
    expect(body).not.toHaveProperty('negative_prompt')
    expect(body).not.toHaveProperty('messages')
    if (withCard) expect(body.input_references).toEqual([{ type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from('avatar pixels').toString('base64')}` } }])
    else expect(body).not.toHaveProperty('input_references')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([401, 402, 429, 500])('surfaces provider errors without retrying a paid request (%s)', async (status) => {
    const fetcher = vi.fn(async () => new Response('{}', { status }))
    vi.stubGlobal('fetch', fetcher)
    await expect(drawOpenRouterPicture('secret', { plan: readImagePlan({ endpoints: [endpoint] }, MODEL, true), prompt: 'A forest.' })).rejects.toThrow('OpenRouter')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not follow a remote URL when inline image bytes were requested', async () => {
    const fetcher = vi.fn(async () => Response.json({ data: [{ url: 'http://localhost/private' }] }))
    vi.stubGlobal('fetch', fetcher)
    await expect(drawOpenRouterPicture('secret', { plan: readImagePlan({ endpoints: [endpoint] }, MODEL, false), prompt: 'A forest.' })).rejects.toThrow('may have been charged')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
