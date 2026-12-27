import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawNanoGptPicture, listNanoGptModels, planNanoGptImage, readNanoGptBalance, readNanoGptModels, readNanoGptPlan } from './nanogptPictures'

const ID = 'vendor/family/portrait'
const model = {
  id: ID, name: 'Portrait', endpoints: `/api/v1/images/models/${ID}/endpoints`,
  capabilities: { image_generation: true, image_to_image: true, inpainting: false, nsfw: false },
}
const supported = { resolution: { type: 'enum', values: ['1k', '2k'], default: '1k' }, n: { type: 'range', min: 1, max: 4 } }
const pricing = [
  { billable: 'output_image', unit: 'image', cost_usd: 0.03, resolution: '1k' },
  { billable: 'output_image', unit: 'image', cost_usd: 0.07, resolution: '2k' },
]
const priced = (prices: object[], parameters: object = supported) => ({ id: ID, endpoints: [{ supported_parameters: parameters, pricing: prices }] })
const plan = { model: ID, parameters: { resolution: '1k', n: 1 }, costUsd: 0.03, detail: '' }
afterEach(() => vi.unstubAllGlobals())

describe('NanoGPT images', () => {
  it('lists the models that accept an avatar, and which ones NanoGPT says are uncensored', () => {
    expect(readNanoGptModels({ data: [
      model,
      { ...model, id: 'free', name: 'Free', capabilities: { ...model.capabilities, nsfw: true } },
      { ...model, id: 'text-only', capabilities: { ...model.capabilities, image_to_image: false } },
      { ...model, id: 'upscaler', capabilities: { ...model.capabilities, image_generation: false } },
    ] })).toEqual([{ id: 'free', name: 'Free', uncensored: true }, { id: ID, name: 'Portrait' }])
  })

  it('finds the price at the address the catalog gives, without sending a key', async () => {
    const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/endpoints') ? priced(pricing) : { data: [model] }))
    vi.stubGlobal('fetch', fetcher)
    expect(await listNanoGptModels()).toHaveLength(1)
    expect(await planNanoGptImage(ID, true)).toMatchObject({ parameters: { resolution: '1k', n: 1 }, costUsd: 0.03 })
    expect(fetcher.mock.calls.at(-1)![0]).toBe(`https://nano-gpt.com/api/v1/images/models/${ID}/endpoints`)
    for (const [, init] of vi.mocked(fetch).mock.calls) expect(init?.headers).not.toHaveProperty('x-api-key')
    await expect(planNanoGptImage('', true)).rejects.toThrow('Choose a NanoGPT image model')
    await expect(planNanoGptImage('gone', true)).rejects.toThrow('no longer available')
  })

  it('asks for an avatar before a model that draws from one, without calling NanoGPT', async () => {
    const reference = { ...model, id: 'vidu-q2-reference', endpoints: '/api/v1/images/models/vidu-q2-reference/endpoints' }
    const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/endpoints') ? priced(pricing) : { data: [reference] }))
    vi.stubGlobal('fetch', fetcher)
    await expect(planNanoGptImage('vidu-q2-reference', false)).rejects.toThrow('needs an avatar')
    expect(fetcher).not.toHaveBeenCalled()
    expect(await planNanoGptImage('vidu-q2-reference', true)).toMatchObject({ model: 'vidu-q2-reference' })
  })

  it('never leaves NanoGPT for an address found in the catalog', async () => {
    const fetcher = vi.fn(async () => Response.json({ data: [{ ...model, endpoints: 'https://elsewhere.test/api/check-balance' }] }))
    vi.stubGlobal('fetch', fetcher)
    await expect(planNanoGptImage(ID, true)).rejects.toThrow('did not give the price')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('counts the reference, and says a price is variable when it is not certain', () => {
    const reference = { billable: 'input_image', unit: 'image', cost_usd: 0.01 }
    expect(readNanoGptPlan(priced([...pricing, reference]), ID, true).costUsd).toBeCloseTo(0.04)
    expect(readNanoGptPlan(priced([...pricing, reference]), ID, false).costUsd).toBe(0.03)
    for (const prices of [[], [pricing[1]!], [{ ...pricing[0], unit: 'token' }], [{ ...pricing[0], cost_usd: -1 }], [pricing[0]!, pricing[0]!]]) {
      expect(readNanoGptPlan(priced(prices), ID, true).costUsd).toBeNull()
    }
  })

  it('prefers a portrait among sizes in pixels', () => {
    const sizes = { resolution: { values: ['1024x1024', '1216x832', '832x1216'] } }
    expect(readNanoGptPlan(priced([], sizes), ID, true).parameters.resolution).toBe('832x1216')
  })

  it('checks the key by reading the balance', async () => {
    const fetcher = vi.fn(async () => Response.json({ usd_balance: '4.20' }))
    vi.stubGlobal('fetch', fetcher)
    expect(await readNanoGptBalance('key')).toBe(4.2)
    expect(vi.mocked(fetch).mock.calls[0]).toMatchObject(['https://nano-gpt.com/api/check-balance', { method: 'POST', headers: { 'x-api-key': 'key' } }])
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
    await expect(readNanoGptBalance('key')).rejects.toThrow('Check the key')
  })

  it('sends the scene and the avatar, and reads the picture and its cost', async () => {
    const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: Buffer.from('picture').toString('base64') }], cost: 0.03 }))
    vi.stubGlobal('fetch', fetcher)
    const result = await drawNanoGptPicture('key', { plan, prompt: 'A window.', reference: { bytes: Buffer.from('avatar'), mime: 'image/png' } })
    expect(result).toEqual({ image: Buffer.from('picture'), costUsd: 0.03 })
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body))).toEqual({
      model: ID, prompt: 'A window.', resolution: '1k', n: 1,
      input_references: [`data:image/png;base64,${Buffer.from('avatar').toString('base64')}`],
    })
  })

  it('follows a link to the picture without the key, and only over https', async () => {
    const answer = (url: string) => vi.fn(async (asked: string) => asked === url ? new Response('picture') : Response.json({ data: [{ url }] }))
    vi.stubGlobal('fetch', answer('https://files.test/a.png'))
    expect((await drawNanoGptPicture('key', { plan, prompt: 'x' })).image.toString()).toBe('picture')
    expect(vi.mocked(fetch).mock.calls[1]![1]).not.toHaveProperty('headers')
    vi.stubGlobal('fetch', answer('http://files.test/a.png'))
    await expect(drawNanoGptPicture('key', { plan, prompt: 'x' })).rejects.toThrow('may have been charged')
  })

  it('explains refusals', async () => {
    const refuse = (status: number, error: unknown) => vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error }, { status })))
    const draw = () => drawNanoGptPicture('key', { plan, prompt: 'x' })
    refuse(401, { message: 'no' }); await expect(draw()).rejects.toThrow('refused the key')
    refuse(402, 'Insufficient balance'); await expect(draw()).rejects.toThrow('not enough left')
    refuse(400, { code: 'content_policy_violation', message: 'no' }); await expect(draw()).rejects.toThrow('refused to draw that scene')
    refuse(403, { message: 'Not available in your country' }); await expect(draw()).rejects.toThrow('Not available in your country')
  })
})
