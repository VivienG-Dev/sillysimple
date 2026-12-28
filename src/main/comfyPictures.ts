import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isLocalAddress } from '@shared/providers'

// Pictures drawn by the user's own ComfyUI, on this computer or another one of theirs:
//   - qwen: Qwen-Image-2.1 Turbo. The recipe is ComfyUI's own template for editing with that
//     model ("Qwen Image 2.1 Turbo: Image Edit"), without the parts the app has no use for
//     (the prompt enhancer, the comparison of before and after).
//   - anima: Anima with its Turbo LoRA, for anime pictures. A node made by others, Anima Ref
//     Adapter, has it draw the character and the art style of the avatar.
// https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1
// https://github.com/ArcAnima/ComfyUI-Anima-Ref-Adapter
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

/** Anima's own canvas: its picture does not take the shape of the reference. */
const ANIMA_CANVAS = { width: 768, height: 1024 }

/** A file a recipe needs: where ComfyUI lists it, and the names to look for, the best one first. */
interface Needed {
  node: string
  input: string
  folder: string
  file: string
  like: readonly RegExp[]
}
type Files<T> = Record<keyof T, string>

const QWEN = {
  model: { node: 'UNETLoader', input: 'unet_name', folder: 'diffusion_models', file: 'qwen_image_2.1_turbo_int8_convrot.safetensors', like: [/^qwen_image_2\.1_turbo.*int8/i, /^qwen_image_2\.1_turbo/i] },
  encoder: { node: 'CLIPLoader', input: 'clip_name', folder: 'text_encoders', file: 'qwen3vl_8b_int8_convrot.safetensors', like: [/^qwen3vl_8b.*int8/i, /^qwen3vl_8b/i] },
  vae: { node: 'VAELoader', input: 'vae_name', folder: 'vae', file: 'qwen_image_2.1_vae_bf16.safetensors', like: [/^qwen_image_2\.1_vae/i] },
} satisfies Record<string, Needed>

const ANIMA = {
  model: { node: 'UNETLoader', input: 'unet_name', folder: 'diffusion_models', file: 'anima-base-v1.0.safetensors', like: [/^anima[-_]base[-_]?v1/i] },
  turbo: { node: 'LoraLoaderModelOnly', input: 'lora_name', folder: 'loras', file: 'anima-turbo-lora-v0.2.safetensors', like: [/^anima-turbo-lora-v0\.2/i, /^anima-turbo-lora/i] },
  encoder: { node: 'CLIPLoader', input: 'clip_name', folder: 'text_encoders', file: 'qwen_3_06b_base.safetensors', like: [/^qwen_3_06b/i] },
  vae: { node: 'VAELoader', input: 'vae_name', folder: 'vae', file: 'qwen_image_vae.safetensors', like: [/^qwen_image_vae/i] },
} satisfies Record<string, Needed>
/** The node lists this file before it is there, and downloads it (183 MB) the first time it is used. */
const ADAPTER = { node: 'AnimaRefAdapter', input: 'lora_name', folder: 'loras', file: 'anima_ref_adapter_v2_r64.safetensors', like: [/^anima_ref_adapter_v2/i] } satisfies Needed

/** Used when it is there: finer details, by Anima's own authors. At this strength it leaves the style to the avatar. */
const BOOST = { node: 'LoraLoaderModelOnly', input: 'lora_name', folder: 'loras', file: 'anima-highres-aesthetic-boost.safetensors', like: [/^anima-highres-aesthetic-boost/i] } satisfies Needed
const BOOST_STRENGTH = 0.7

export type ComfyFiles = Files<typeof QWEN>
/** Without `adapter`, there is no avatar to draw from. */
export type AnimaFiles = Files<typeof ANIMA> & { adapter?: string; boost?: string }

/** The size a reference is sent in: its own shape, about a megapixel. */
export function comfyReferenceSize(size: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.sqrt(PIXELS / (size.width * size.height))
  const side = (length: number): number => Math.max(SIDE_STEP, Math.round((length * scale) / SIDE_STEP) * SIDE_STEP)
  return { width: side(size.width), height: side(size.height) }
}

/** Finds what Qwen-Image needs in ComfyUI, or says what is missing. */
export async function findComfyFiles(address: string): Promise<ComfyFiles> {
  if (!(await hasNode(address, 'TextEncodeQwenImage21'))) throw new Error('This ComfyUI is too old for Qwen-Image-2.1. Update it, then try again.')
  return findFiles(address, QWEN, 'Qwen Image 2.1 Turbo: Image Edit')
}

/** The same for Anima. The adapter is only needed to draw from an avatar. */
export async function findAnimaFiles(address: string, withCard: boolean): Promise<AnimaFiles> {
  if (withCard && !(await hasNode(address, ADAPTER.node))) {
    throw new Error('ComfyUI does not have the node Anima Ref Adapter, which draws from the avatar. Put github.com/ArcAnima/ComfyUI-Anima-Ref-Adapter in its custom_nodes folder, then restart ComfyUI.')
  }
  const files = await findFiles(address, withCard ? { ...ANIMA, adapter: ADAPTER } : ANIMA, 'Anima Base v1')
  const boost = await findFile(address, BOOST)
  return { ...files, ...(boost && { boost }) }
}

const hasNode = async (address: string, node: string): Promise<boolean> => Boolean(object(await call(address, `/object_info/${node}`))[node])

async function findFile(address: string, { node, input, like }: Needed): Promise<string | null> {
  const names = optionsOf(await call(address, `/object_info/${node}`), node, input)
  // Files sorted in folders are listed with them: "qwen\qwen_image_2.1…" on Windows.
  for (const pattern of like) {
    const name = names.find((entry) => pattern.test(entry.split(/[\\/]/).at(-1)!))
    if (name) return name
  }
  return null
}

/** Finds the files of a recipe, or says which ones are missing and where they go. */
async function findFiles<T extends Record<string, Needed>>(address: string, needed: T, template: string): Promise<Files<T>> {
  const wanted = Object.entries(needed)
  const found = await Promise.all(wanted.map(([, file]) => findFile(address, file)))
  const missing = wanted.filter((_, index) => !found[index])
  if (missing.length > 0) {
    throw new Error(`ComfyUI does not have ${missing.map(([, { file, folder }]) => `${file} (in models/${folder})`).join(', ')}. Its template “${template}” downloads what is missing.`)
  }
  return Object.fromEntries(wanted.map(([key], index) => [key, found[index]])) as Files<T>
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

const step = (class_type: string, inputs: ObjectValue): ObjectValue => ({ class_type, inputs })

/** The recipe, in the form ComfyUI takes ("API format"): each step names the ones it takes from. */
export function comfyRecipe(files: ComfyFiles, order: { prompt: string; seed: number; reference?: string }): ObjectValue {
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

/** The recipe for Anima: 8 steps with its Turbo LoRA. The adapter goes after the LoRA, and reads the avatar. */
export function animaRecipe(files: AnimaFiles, order: { prompt: string; seed: number; reference?: string }): ObjectValue {
  const reference = files.adapter ? order.reference : undefined
  return {
    model: step('UNETLoader', { unet_name: files.model, weight_dtype: 'default' }),
    ...(files.boost && { boost: step('LoraLoaderModelOnly', { model: ['model', 0], lora_name: files.boost, strength_model: BOOST_STRENGTH }) }),
    turbo: step('LoraLoaderModelOnly', { model: [files.boost ? 'boost' : 'model', 0], lora_name: files.turbo, strength_model: 1 }),
    encoder: step('CLIPLoader', { clip_name: files.encoder, type: 'stable_diffusion', device: 'default' }),
    vae: step('VAELoader', { vae_name: files.vae }),
    ...(reference && {
      reference: step('LoadImage', { image: reference }),
      // Guidance 1 is the one for Turbo: more would need a second pass at each step.
      adapter: step('AnimaRefAdapter', {
        model: ['turbo', 0],
        vae: ['vae', 0],
        image: ['reference', 0],
        lora_name: files.adapter,
        ref_guidance: 1,
        correction: 'apg',
        strength: 1,
        ref_end: 1,
        ref_megapixels: 1,
      }),
    }),
    sampling: step('ModelSamplingAuraFlow', { model: [reference ? 'adapter' : 'turbo', 0], shift: 3, sampling: 'flow' }),
    words: step('CLIPTextEncode', { clip: ['encoder', 0], text: order.prompt }),
    // Turbo works without a list of what to avoid.
    nothing: step('ConditioningZeroOut', { conditioning: ['words', 0] }),
    canvas: step('EmptySD3LatentImage', { ...ANIMA_CANVAS, batch_size: 1 }),
    drawing: step('KSampler', {
      model: ['sampling', 0],
      positive: ['words', 0],
      negative: ['nothing', 0],
      latent_image: ['canvas', 0],
      seed: order.seed,
      steps: 8,
      cfg: 1,
      sampler_name: 'res_multistep',
      scheduler: 'simple',
      denoise: 1,
    }),
    pixels: step('VAEDecode', { samples: ['drawing', 0], vae: ['vae', 0] }),
    picture: step('PreviewImage', { images: ['pixels', 0] }),
  }
}

export async function drawComfyPicture(
  address: string,
  order: { model: 'qwen' | 'anima'; prompt: string; /** A PNG of comfyReferenceSize(). */ reference?: Buffer },
  /** How often to ask whether it is done. */
  every = 1000,
): Promise<Buffer> {
  // Looked for before the avatar is sent.
  const anima = order.model === 'anima' ? await findAnimaFiles(address, Boolean(order.reference)) : null
  const qwen = anima ? null : await findComfyFiles(address)
  const reference = order.reference && (await upload(address, order.reference))
  const wanted = { prompt: order.prompt, seed: Math.floor(Math.random() * 2 ** 48), ...(reference && { reference }) }
  const recipe = anima ? animaRecipe(anima, wanted) : comfyRecipe(qwen!, wanted)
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
  throw new Error('ComfyUI took more than 15 minutes, so the picture was stopped. Check that nothing else fills the graphics card and, for Qwen-Image, that the int8 files are used.')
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
