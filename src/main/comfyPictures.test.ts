import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { comfyAddress, pictureDestination } from '@shared/providers'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { animaRecipe, comfyRecipe, comfyReferenceSize, drawComfyPicture, findAnimaFiles, findComfyFiles, readComfyDevice } from './comfyPictures'

const MODEL = 'qwen_image_2.1_turbo_int8_convrot.safetensors'
const ENCODER = 'qwen3vl_8b_int8_convrot.safetensors'
const VAE = 'qwen_image_2.1_vae_bf16.safetensors'
const files = { model: MODEL, encoder: ENCODER, vae: VAE }
const anima = { model: 'anima-base-v1.0.safetensors', turbo: 'anima-turbo-lora-v0.2.safetensors', encoder: 'qwen_3_06b_base.safetensors', vae: 'qwen_image_vae.safetensors' }
const ADAPTER = 'anima_ref_adapter_v2_r64.safetensors'
const done = { status: { status_str: 'success', completed: true, messages: [] }, outputs: { picture: { images: [{ filename: 'a.png', subfolder: '', type: 'temp' }] } } }

describe('ComfyUI', () => {
  let server: Server
  let address: string
  let asked: { path: string; body: string }[]
  /** What the server has, and how the picture goes. Changed by each test. */
  let comfy: { models: string[]; loras: string[]; adapter: boolean; tooOld: boolean; history: (object | null)[]; queued: boolean; refuse: object | null }

  beforeEach(async () => {
    asked = []
    comfy = { models: ['other.safetensors', `qwen\\${MODEL}`, anima.model], loras: ['anima-turbo-lora-v0.1.safetensors', anima.turbo], adapter: true, tooOld: false, history: [null, done], queued: true, refuse: null }
    server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        const path = request.url!
        asked.push({ path, body: Buffer.concat(chunks).toString('latin1') })
        const say = (body: unknown, status = 200): void => void response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
        if (path === '/object_info/TextEncodeQwenImage21') return say(comfy.tooOld ? {} : { TextEncodeQwenImage21: {} })
        // The two ways ComfyUI writes a list of choices.
        if (path === '/object_info/UNETLoader') return say({ UNETLoader: { input: { required: { unet_name: [comfy.models, {}] } } } })
        if (path === '/object_info/CLIPLoader') return say({ CLIPLoader: { input: { required: { clip_name: ['COMBO', { options: [ENCODER, anima.encoder] }] } } } })
        if (path === '/object_info/VAELoader') return say({ VAELoader: { input: { required: { vae_name: [[VAE, anima.vae]] } } } })
        if (path === '/object_info/LoraLoaderModelOnly') return say({ LoraLoaderModelOnly: { input: { required: { lora_name: [comfy.loras, {}] } } } })
        if (path === '/object_info/AnimaRefAdapter') return say(comfy.adapter ? { AnimaRefAdapter: { input: { required: { lora_name: [[ADAPTER, ...comfy.loras], {}] } } } } : {})
        if (path === '/system_stats') return say({ devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 5070 Ti : cudaMallocAsync' }] })
        if (path === '/upload/image') return say({ name: 'sillysimple-avatar.png', subfolder: '', type: 'input' })
        if (path === '/prompt') return comfy.refuse ? say(comfy.refuse, 400) : say({ prompt_id: 'job', number: 1, node_errors: {} })
        if (path === '/queue') return say({ queue_running: comfy.queued ? [[1, 'job', {}, {}, []]] : [], queue_pending: [] })
        if (path === '/history/job') {
          const entry = comfy.history.length > 1 ? comfy.history.shift() : comfy.history[0]
          return say(entry ? { job: entry } : {})
        }
        if (path.startsWith('/view?')) return void response.writeHead(200).end('picture')
        say({}, 404)
      })
    })
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => new Promise((closed) => server.close(closed)))

  const draw = () => drawComfyPicture(address, { model: 'qwen', prompt: 'A window.', reference: Buffer.from('avatar') }, 1)

  it('draws from the avatar, and waits for the picture', async () => {
    expect((await draw()).toString()).toBe('picture')
    const { prompt } = JSON.parse(asked.find(({ path }) => path === '/prompt')!.body)
    expect(prompt.model.inputs.unet_name).toBe(`qwen\\${MODEL}`)
    expect(prompt.reference.inputs.image).toBe('sillysimple-avatar.png')
    expect(prompt.words.inputs).toMatchObject({ prompt: 'A window.', 'images.image_1': ['reference', 0] })
    expect(asked.find(({ path }) => path === '/upload/image')!.body).toContain('avatar')
    expect(asked.at(-1)!.path).toBe('/view?filename=a.png&subfolder=&type=temp')
  })

  it('draws from words alone, upright, when there is no avatar', async () => {
    await drawComfyPicture(address, { model: 'qwen', prompt: 'A window.' }, 1)
    expect(asked.some(({ path }) => path === '/upload/image')).toBe(false)
    const recipe = comfyRecipe(files, { prompt: 'A window.', seed: 1 }) as Record<string, { inputs: Record<string, unknown> }>
    expect(recipe['drawing']!.inputs['latent_image']).toEqual(['canvas', 0])
    expect(recipe['words']!.inputs).not.toHaveProperty('images.image_1')
  })

  it('only takes from steps that are there', () => {
    for (const reference of [undefined, 'avatar.png']) {
      const order = { prompt: 'x', seed: 1, ...(reference && { reference }) }
      for (const recipe of [comfyRecipe(files, order), animaRecipe({ ...anima, ...(reference && { adapter: ADAPTER }) }, order)] as Record<string, { inputs: Record<string, unknown> }>[]) {
        for (const { inputs } of Object.values(recipe)) for (const input of Object.values(inputs)) if (Array.isArray(input)) expect(recipe).toHaveProperty(String(input[0]))
      }
    }
  })

  it('draws anime with Anima, the adapter between its Turbo LoRA and the rest', async () => {
    await drawComfyPicture(address, { model: 'anima', prompt: '1girl, window', reference: Buffer.from('avatar') }, 1)
    const { prompt } = JSON.parse(asked.find(({ path }) => path === '/prompt')!.body)
    expect(prompt.turbo.inputs).toMatchObject({ model: ['model', 0], lora_name: anima.turbo })
    expect(prompt.adapter.inputs).toMatchObject({ model: ['turbo', 0], image: ['reference', 0], lora_name: ADAPTER, ref_guidance: 1 })
    expect(prompt.sampling.inputs.model).toEqual(['adapter', 0])
    expect(prompt.reference.inputs.image).toBe('sillysimple-avatar.png')
    expect(prompt.words.inputs.text).toBe('1girl, window')
  })

  it('only asks for the adapter when there is an avatar', async () => {
    comfy.adapter = false
    await expect(findAnimaFiles(address, true)).rejects.toThrow('custom_nodes')
    expect(await findAnimaFiles(address, false)).toEqual(anima)
    await drawComfyPicture(address, { model: 'anima', prompt: '1girl, window' }, 1)
    const { prompt } = JSON.parse(asked.find(({ path }) => path === '/prompt')!.body)
    expect(prompt).not.toHaveProperty('adapter')
    expect(prompt.sampling.inputs.model).toEqual(['turbo', 0])
    // Better with this one, but not needed.
    comfy.loras.push('anima\\anima-highres-aesthetic-boost.safetensors')
    const boosted = await findAnimaFiles(address, false)
    expect(boosted.boost).toBe('anima\\anima-highres-aesthetic-boost.safetensors')
    const recipe = animaRecipe(boosted, { prompt: 'x', seed: 1 }) as Record<string, { inputs: Record<string, unknown> }>
    expect(recipe['boost']!.inputs).toMatchObject({ model: ['model', 0], strength_model: 0.7 })
    expect(recipe['turbo']!.inputs['model']).toEqual(['boost', 0])
    comfy.loras = []
    await expect(findAnimaFiles(address, false)).rejects.toThrow(`${anima.turbo} (in models/loras). Its template “Anima Base v1”`)
  })

  it('says what is missing, and where it goes', async () => {
    comfy.models = ['qwen_image_2.1_int8_convrot.safetensors']
    await expect(findComfyFiles(address)).rejects.toThrow(`${MODEL} (in models/diffusion_models)`)
    comfy.tooOld = true
    await expect(findComfyFiles(address)).rejects.toThrow('too old')
  })

  it('prefers the light file to the full one', async () => {
    comfy.models = ['qwen_image_2.1_turbo_bf16.safetensors', MODEL]
    expect(await findComfyFiles(address)).toEqual(files)
  })

  it('explains what went wrong', async () => {
    const failed = (name: string, details: object) => ({ status: { status_str: 'error', completed: false, messages: [['execution_start', {}], [name, details]] }, outputs: {} })
    comfy.history = [failed('execution_error', { exception_message: 'Allocation on device 0 would exceed allowed memory.' })]
    await expect(draw()).rejects.toThrow('ran out of memory')
    comfy.history = [failed('execution_interrupted', {})]
    await expect(draw()).rejects.toThrow('stopped in ComfyUI')
    comfy.history = [null]
    comfy.queued = false
    await expect(draw()).rejects.toThrow('taken out of ComfyUI')
    comfy.refuse = { error: { message: 'Prompt outputs failed validation' }, node_errors: { model: { errors: [{ message: 'Value not in list', details: 'unet_name' }] } } }
    await expect(draw()).rejects.toThrow('Value not in list: unet_name')
  })

  it('names the graphics card, and says when nothing answers', async () => {
    expect(await readComfyDevice(address)).toBe('NVIDIA GeForce RTX 5070 Ti')
    await expect(findComfyFiles('http://127.0.0.1:1')).rejects.toThrow('does not answer at http://127.0.0.1:1')
  })

  it('sends the avatar in its own shape, at about a megapixel', () => {
    expect(comfyReferenceSize({ width: 400, height: 600 })).toEqual({ width: 832, height: 1248 })
    expect(comfyReferenceSize({ width: 3000, height: 3000 })).toEqual({ width: 1024, height: 1024 })
  })

  it('reads an address as people type it', () => {
    expect(comfyAddress(' 192.168.1.20:8188 ')).toBe('http://192.168.1.20:8188')
    expect(comfyAddress('https://pc.tailnet.ts.net/')).toBe('https://pc.tailnet.ts.net')
    expect(comfyAddress('localhost:8188')).toBe('http://localhost:8188')
    for (const wrong of ['', 'file:///etc/passwd', 'not an address']) expect(comfyAddress(wrong)).toBeNull()
    const picture = { ...DEFAULT_SETTINGS.picture, engine: 'comfyui' as const }
    expect(pictureDestination(picture)).toBe('ComfyUI on this computer')
    expect(pictureDestination({ ...picture, comfyUrl: 'http://192.168.1.20:8188' })).toBe('your ComfyUI at 192.168.1.20:8188')
  })
})
