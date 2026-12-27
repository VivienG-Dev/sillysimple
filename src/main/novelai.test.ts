import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawPicture, firstInZip, readAccount } from './novelai'
import { createZip } from './zip'

afterEach(() => vi.unstubAllGlobals())

async function zipOf(data: Buffer, compress: boolean): Promise<Buffer> {
  const file = join(mkdtempSync(join(tmpdir(), 'silly-nai-')), 'a.zip')
  const zip = await createZip(file)
  await zip.add('image_0.png', data, { compress })
  await zip.close()
  return readFileSync(file)
}
const picture = Buffer.from('a picture, a picture, a picture, a picture')

describe('NovelAI', () => {
  it('takes the picture out of the zip, compressed or not', async () => {
    expect(firstInZip(await zipOf(picture, true)).equals(picture)).toBe(true)
    expect(firstInZip(await zipOf(picture, false)).equals(picture)).toBe(true)
    expect(() => firstInZip(Buffer.from('<html>'))).toThrow('not a picture')
  })

  it('reads the plan and what is left', async () => {
    const answer = { tier: 3, active: true, trainingStepsLeft: { fixedTrainingStepsLeft: 700, purchasedTrainingSteps: 90 } }
    vi.stubGlobal('fetch', async () => Response.json(answer))
    expect(await readAccount('t')).toEqual({ opus: true, anlas: 790 })
    vi.stubGlobal('fetch', async () => Response.json({ ...answer, tier: 1 }))
    expect((await readAccount('t')).opus).toBe(false)
  })

  it.each(['curated', 'full'] as const)('uses the card for both character and style with %s', async (model) => {
    const zip = await zipOf(picture, true)
    let form: FormData | undefined
    vi.stubGlobal('fetch', async (_url: string, init: { body: FormData }) => {
      form = init.body
      return new Response(new Uint8Array(zip))
    })
    const drawn = await drawPicture('t', { model, prompt: '1girl', avoid: 'lowres', seed: 7, reference: Buffer.from('card') })
    expect(drawn.equals(picture)).toBe(true)
    const request = JSON.parse(await (form!.get('request') as Blob).text())
    expect(request).toMatchObject({
      model: `nai-diffusion-4-5-${model}`,
      input: '1girl',
      parameters: {
        seed: 7,
        negative_prompt: 'lowres',
        director_reference_descriptions: [{ caption: { base_caption: 'character&style', char_captions: [] }, legacy_uc: false }],
        director_reference_information_extracted: [1],
        director_reference_strength_values: [1],
        director_reference_secondary_strength_values: [0],
      },
    })
    expect(request.parameters.director_reference_images_cached[0].data).toBe('director_ref_0')
    expect(await (form!.get('director_ref_0') as Blob).text()).toBe('card')

    await drawPicture('t', { model, prompt: '1girl', avoid: '', seed: 7 })
    expect(form!.has('director_ref_0')).toBe(false)
    expect(await (form!.get('request') as Blob).text()).not.toContain('director_reference')
  })

  it('says what went wrong in words', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    await expect(readAccount('t')).rejects.toThrow('refused the token')
    vi.stubGlobal('fetch', async () => new Response('{"message":"Bad size"}', { status: 400 }))
    await expect(readAccount('t')).rejects.toThrow('(400): Bad size')
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')))
    await expect(readAccount('t')).rejects.toThrow('could not be reached')
  })
})
