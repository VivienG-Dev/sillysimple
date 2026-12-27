import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isLocalAddress } from '@shared/providers'

// Pictures drawn by the user's own ComfyUI, on this computer or another one of theirs, with
// Qwen-Image-2.1 Turbo. The recipe is ComfyUI's own template for editing with that model
// ("Qwen Image 2.1 Turbo: Image Edit"), without the parts the app has no use for (the
// prompt enhancer, the comparison of before and after).
// https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1
// https://docs.comfy.org/development/comfyui-server/comms_routes

type ObjectValue = Record<string, unknown>
const object = (value: unknown): ObjectValue => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as ObjectValue) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const MAX_IMAGE_BYTES = 60 * 1024 * 1024
/** The first picture of a session loads three models, from a hard drive at worst. */
const DRAW_MS = 15 * 60_000
/** How long the server may stay silent while it draws: a computer that went to sleep does not come back. */
const LOST_MS = 60_000

/** The schedule Turbo was made for: 8 steps. Another number of steps needs another list. */
const SIGMAS = '1.0, 0.978453, 0.95418, 0.926626, 0.89508, 0.845148, 0.704534, 0.414568, 0'
/** Without a reference. With one, the picture takes its shape: another one makes the face drift. */
const PORTRAIT = { width: 832, height: 1216 }
/** Sides are multiples of 32 for this model, and a picture of about a megapixel takes seconds. */
const SIDE_STEP = 32
const PIXELS = 1024 * 1024

export interface ComfyFiles {
  model: string
  encoder: string
  vae: string
}

/** What the recipe needs: where ComfyUI lists it, and the file to look for, the lightest first. */
const NEEDED = {
  model: { node: 'UNETLoader', input: 'unet_name', folder: 'diffusion_models', file: 'qwen_image_2.1_turbo_int8_convrot.safetensors', like: [/^qwen_image_2\.1_turbo.*int8/i, /^qwen_image_2\.1_turbo/i] },
  encoder: { node: 'CLIPLoader', input: 'clip_name', folder: 'text_encoders', file: 'qwen3vl_8b_int8_convrot.safetensors', like: [/^qwen3vl_8b.*int8/i, /^qwen3vl_8b/i] },
  vae: { node: 'VAELoader', input: 'vae_name', folder: 'vae', file: 'qwen_image_2.1_vae_bf16.safetensors', like: [/^qwen_image_2\.1_vae/i] },
} as const

/** The size a reference is sent in: its own shape, about a megapixel. */
export function comfyReferenceSize(size: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.sqrt(PIXELS / (size.width * size.height))
  const side = (length: number): number => Math.max(SIDE_STEP, Math.round((length * scale) / SIDE_STEP) * SIDE_STEP)
  return { width: side(size.width), height: side(size.height) }
}

/** Finds the model's files in ComfyUI, or says which ones are missing and where they go. */
export async function findComfyFiles(address: string): Promise<ComfyFiles> {
  const node = object(await call(address, '/object_info/TextEncodeQwenImage21'))
  if (!node['TextEncodeQwenImage21']) throw new Error('This ComfyUI is too old for Qwen-Image-2.1. Update it, then try again.')

  const found = await Promise.all(
    Object.values(NEEDED).map(async ({ node, input, like }) => {
      const names = optionsOf(await call(address, `/object_info/${node}`), node, input)
      // Files sorted in folders are listed with them: "qwen\qwen_image_2.1…" on Windows.
      for (const pattern of like) {
        const name = names.find((entry) => pattern.test(entry.split(/[\\/]/).at(-1)!))
        if (name) return name
      }
      return null
    }),
  )
  const missing = Object.values(NEEDED).filter((_, index) => !found[index])
  if (missing.length > 0) {
    throw new Error(`ComfyUI does not have ${missing.map(({ file, folder }) => `${file} (in models/${folder})`).join(', ')}. Its template “Qwen Image 2.1 Turbo: Image Edit” downloads what is missing.`)
  }
  const [model, encoder, vae] = found as string[]
  return { model: model!, encoder: encoder!, vae: vae! }
}

/** The choices of a node's list. ComfyUI writes them in two ways, depending on the age of the node. */
function optionsOf(answer: unknown, node: string, input: string): string[] {
  const inputs = object(object(object(answer)[node])['input'])
  const [kind, details] = list(object(inputs['required'])[input])
  return (Array.isArray(kind) ? kind : list(object(details)['options'])).filter((name): name is string => typeof name === 'string')
}

/** The graphics card ComfyUI draws with: "NVIDIA GeForce RTX 5070 Ti". Null when it does not say. */
export async function readComfyDevice(address: string): Promise<string | null> {
  const name = object(list(object(await call(address, '/system_stats'))['devices'])[0])['name']
  if (typeof name !== 'string') return null
  return name.replace(/^cuda:\d+\s+/, '').replace(/\s+:\s+\S+$/, '').trim() || null
}

/** The recipe, in the form ComfyUI takes ("API format"): each step names the ones it takes from. */
export function comfyRecipe(files: ComfyFiles, order: { prompt: string; seed: number; reference?: string }): ObjectValue {
  const step = (class_type: string, inputs: ObjectValue): ObjectValue => ({ class_type, inputs })
  return {
    model: step('UNETLoader', { unet_name: files.model, weight_dtype: 'default' }),
    cache: step('QwenImage21Cache', { model: ['model', 0], device: 'auto', dtype: 'default' }),
    encoder: step('CLIPLoader', { clip_name: files.encoder, type: 'qwen_image', device: 'default' }),
    vae: step('VAELoader', { vae_name: files.vae }),
    ...(order.reference
      ? { reference: step('LoadImage', { image: order.reference }) }
      : { canvas: step('EmptyLatentImage', { ...PORTRAIT, batch_size: 1 }) }),
    // `resolution` 0: the reference is used at the size it is sent in, and gives the picture its own.
    words: step('TextEncodeQwenImage21', {
      clip: ['encoder', 0],
      vae: ['vae', 0],
      prompt: order.prompt,
      negative_prompt: '',
      resolution: 0,
      targets: 1,
      ...(order.reference && { 'images.image_1': ['reference', 0] }),
    }),
    guider: step('CFGGuider', { model: ['cache', 0], positive: ['words', 0], negative: ['words', 1], cfg: 1 }),
    noise: step('RandomNoise', { noise_seed: order.seed }),
    sampler: step('KSamplerSelect', { sampler_name: 'euler' }),
    sigmas: step('ManualSigmas', { sigmas: SIGMAS }),
    drawing: step('SamplerCustomAdvanced', {
      noise: ['noise', 0],
      guider: ['guider', 0],
      sampler: ['sampler', 0],
      sigmas: ['sigmas', 0],
      latent_image: order.reference ? ['words', 2] : ['canvas', 0],
    }),
    pixels: step('VAEDecode', { samples: ['drawing', 0], vae: ['vae', 0] }),
    // Kept in ComfyUI's temporary folder only: the app has its own copy.
    picture: step('PreviewImage', { images: ['pixels', 0] }),
  }
}

export async function drawComfyPicture(
  address: string,
  order: { prompt: string; /** A PNG of comfyReferenceSize(). */ reference?: Buffer },
  /** How often to ask whether it is done. */
  every = 1000,
): Promise<Buffer> {
  const files = await findComfyFiles(address)
  const reference = order.reference && (await upload(address, order.reference))
  const seed = Math.floor(Math.random() * 2 ** 48)
  const recipe = comfyRecipe(files, { prompt: order.prompt, seed, ...(reference && { reference }) })
  const id = object(await call(address, '/prompt', { prompt: recipe }))['prompt_id']
  if (typeof id !== 'string') throw new Error('ComfyUI did not accept this picture.')

  const file = pictureOf(await finished(address, id, every))
  if (!file) throw new Error('ComfyUI finished without a picture.')
  const answer = await reach(address, `/view?${new URLSearchParams(file)}`, {}, 120_000)
  if (!answer.ok || Number(answer.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) throw new Error('The picture could not be fetched from ComfyUI.')
  return Buffer.from(await answer.arrayBuffer())
}

/** Sends the reference. Named after what it holds: the same avatar is only kept once. */
async function upload(address: string, picture: Buffer): Promise<string> {
  const name = `sillysimple-${createHash('sha256').update(picture).digest('hex').slice(0, 16)}.png`
  const form = new FormData()
  form.set('image', new Blob([new Uint8Array(picture)], { type: 'image/png' }), name)
  form.set('type', 'input')
  form.set('overwrite', 'true')
  const answer = await reach(address, '/upload/image', { method: 'POST', body: form }, 60_000)
  const saved = object(await answer.json().catch(() => null))
  if (!answer.ok || typeof saved['name'] !== 'string') throw new Error(`ComfyUI did not take the avatar (${answer.status}).`)
  return saved['subfolder'] ? `${String(saved['subfolder'])}/${saved['name']}` : saved['name']
}

/** Waits for a picture, behind whatever ComfyUI already has to do. */
async function finished(address: string, id: string, every: number): Promise<ObjectValue> {
  const read = async (): Promise<ObjectValue | null> => {
    const entry = object(await call(address, `/history/${id}`))[id]
    return entry ? object(entry) : null
  }
  const until = Date.now() + DRAW_MS
  let heardAt = Date.now()
  while (Date.now() < until) {
    await sleep(every)
    try {
      // The queue first: a picture leaves it for the history, never the other way round.
      const queued = JSON.stringify(waiting(await call(address, '/queue'))).includes(`"${id}"`)
      const entry = await read()
      heardAt = Date.now()
      if (entry) return entry
      if (!queued) throw new Stopped()
    } catch (error) {
      if (error instanceof Stopped) throw new Error('This picture was taken out of ComfyUI before it was drawn.')
      if (Date.now() - heardAt > LOST_MS) throw new Error('ComfyUI stopped answering while it was drawing. Is the computer it runs on still awake?')
    }
  }
  await call(address, '/queue', { delete: [id] }).catch(() => {})
  await call(address, '/interrupt', { prompt_id: id }).catch(() => {})
  throw new Error('ComfyUI took more than 15 minutes, so the picture was stopped. Check that the int8 files are used and that nothing else fills the graphics card.')
}

class Stopped extends Error {}

/** The ids of what is being drawn and what waits. */
const waiting = (answer: unknown): unknown[] =>
  [...list(object(answer)['queue_running']), ...list(object(answer)['queue_pending'])].map((item) => list(item)[1])

/** Where the picture of a finished run is, or an error that says what went wrong. */
function pictureOf(entry: ObjectValue): Record<string, string> | null {
  const status = object(entry['status'])
  if (status['status_str'] === 'error') {
    const said = new Map(list(status['messages']).map((message) => [String(list(message)[0]), object(list(message)[1])]))
    if (said.has('execution_interrupted')) throw new Error('This picture was stopped in ComfyUI.')
    const reason = String(said.get('execution_error')?.['exception_message'] ?? '').trim()
    if (/out of memory|allocation on device/i.test(reason)) throw new Error('The graphics card ran out of memory. Close what else uses it (a game, another model), then try again.')
    throw new Error(`ComfyUI could not draw this picture${reason ? `: ${reason.slice(0, 300)}` : '.'}`)
  }
  for (const output of Object.values(object(entry['outputs']))) {
    const image = object(list(object(output)['images'])[0])
    if (typeof image['filename'] === 'string') return { filename: image['filename'], subfolder: String(image['subfolder'] ?? ''), type: String(image['type'] ?? 'output') }
  }
  return null
}

async function reach(address: string, path: string, init: RequestInit, timeout: number): Promise<Response> {
  try {
    return await fetch(`${address}${path}`, { ...init, signal: AbortSignal.timeout(timeout), redirect: 'error' })
  } catch {
    const mac = process.platform === 'darwin' && !isLocalAddress(address) ? ' On a Mac, also allow SillySimple in System Settings › Privacy & Security › Local Network.' : ''
    throw new Error(`ComfyUI does not answer at ${address}. Check that it is running, and that it was started with --listen if it is on another computer.${mac}`)
  }
}

async function call(address: string, path: string, body?: ObjectValue): Promise<unknown> {
  const answer = await reach(address, path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}, 20_000)
  const text = await answer.text()
  let said: unknown = null
  try {
    said = text ? JSON.parse(text) : null
  } catch {
    if (answer.ok) throw new Error(`What answers at ${address} is not ComfyUI.`)
  }
  if (answer.ok) return said
  // A recipe it cannot follow: the first thing that is wrong with it.
  const { error, node_errors } = object(said)
  const wrong = object(list(object(Object.values(object(node_errors))[0])['errors'])[0])
  const message = [wrong['message'] ?? (typeof error === 'string' ? error : object(error)['message']), wrong['details']].filter(Boolean).join(': ')
  throw new Error(`ComfyUI refused the request (${answer.status})${message ? `: ${message.slice(0, 300)}` : '.'}`)
}
