import type { CloudProviderId, ConnectionSettings, PictureAccount, PictureSettings, VoiceSettings } from './types'

// The online services the app can talk to. All of them accept the OpenAI chat
// format, so one client serves them all (src/core/providers); what differs
// between them is written in src/core/providers/dialects.ts.

export interface CloudProvider {
  id: CloudProviderId
  name: string
  /** One line under the name in the picker. */
  description: string
  baseUrl: string
  /** The page where the user creates an API key. */
  keyUrl: string
  /** What a key of this service looks like, as a placeholder. */
  keyPlaceholder: string
}

export const CLOUD_PROVIDERS: CloudProvider[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description: 'One key for hundreds of models, some of them free.',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-v1-…',
  },
  {
    id: 'nanogpt',
    name: 'NanoGPT',
    description: 'One key for hundreds of models, paid as you go.',
    baseUrl: 'https://nano-gpt.com/api/v1',
    keyUrl: 'https://nano-gpt.com/api',
    keyPlaceholder: 'sk-nano-…',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    description: 'The Claude models, from Anthropic.',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyPlaceholder: 'sk-ant-…',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'The GPT models.',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/settings/organization/api-keys',
    keyPlaceholder: 'sk-…',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    description: 'The Mistral models. Has a free tier.',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai',
    keyPlaceholder: 'Your Mistral API key',
  },
]

export function cloudProvider(id: CloudProviderId | undefined): CloudProvider | null {
  return CLOUD_PROVIDERS.find((provider) => provider.id === id) ?? null
}

/**
 * The name an API key is saved under.
 * - an online service: its id ("openrouter")
 * - a custom server: "custom:" + the server's origin, so a key typed for one
 *   server is never sent to another one
 * - Ollama, or an address that is not a URL: none
 */
export function keySlot(connection: Pick<ConnectionSettings, 'kind' | 'baseUrl' | 'provider'>): string | null {
  if (connection.kind === 'cloud') return cloudProvider(connection.provider)?.id ?? null
  if (connection.kind !== 'custom') return null
  try {
    return `custom:${new URL(connection.baseUrl).origin}`
  } catch {
    return null
  }
}

/** True for an address on this computer (localhost, 127.x.x.x, ::1). */
export function isLocalAddress(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '::1' || /^127(\.\d+){3}$/.test(host)
  } catch {
    return false
  }
}

// --- Voice services ---------------------------------------------------------------

export const ELEVENLABS = {
  name: 'ElevenLabs',
  baseUrl: 'https://api.elevenlabs.io',
  /** The page where the user creates an API key. */
  keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
  keyPlaceholder: 'sk_…',
}

/**
 * The name the API key of a voice service is saved under. Apart from the chat keys on
 * purpose: a key typed for speech is never sent to a chat server, nor the other way round.
 * - ElevenLabs: "voice:elevenlabs"
 * - a speech server: "voice:custom:" + its origin
 * - no voice, or an address that is not a URL: none
 */
export function voiceKeySlot(voice: Pick<VoiceSettings, 'engine' | 'baseUrl'>): string | null {
  if (voice.engine === 'elevenlabs') return 'voice:elevenlabs'
  if (voice.engine !== 'server') return null
  try {
    return `voice:custom:${new URL(voice.baseUrl).origin}`
  } catch {
    return null
  }
}

/**
 * Who receives the text that is read aloud: "ElevenLabs", the host of a speech server
 * on the internet, or null when it stays on this computer (no voice, or a local server).
 */
export function voiceDestination(voice: Pick<VoiceSettings, 'engine' | 'baseUrl'>): string | null {
  if (voice.engine === 'elevenlabs') return ELEVENLABS.name
  if (voice.engine !== 'server' || isLocalAddress(voice.baseUrl)) return null
  try {
    return new URL(voice.baseUrl).host
  } catch {
    return 'that server'
  }
}

// --- Pictures ---------------------------------------------------------------------

export const NOVELAI = {
  name: 'NovelAI',
  baseUrl: 'https://image.novelai.net',
  /** Where the user makes a token: Settings (the gear) > Account > Get Persistent API Token. */
  keyUrl: 'https://novelai.net/stories',
  keyPlaceholder: 'pst-…',
  keySlot: 'picture:novelai',
}

export const OPENROUTER_IMAGES = {
  name: 'OpenRouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  keyUrl: 'https://openrouter.ai/keys',
  keyPlaceholder: 'sk-or-v1-…',
  keySlot: 'picture:openrouter',
}

export const NANOGPT_IMAGES = {
  name: 'NanoGPT',
  baseUrl: 'https://nano-gpt.com/api',
  keyUrl: 'https://nano-gpt.com/api',
  keyPlaceholder: 'sk-nano-…',
  keySlot: 'picture:nanogpt',
}

/** The user's own ComfyUI: no account and no key. */
export const COMFYUI = {
  name: 'ComfyUI',
  baseUrl: '',
  keyUrl: 'https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1',
  keyPlaceholder: '',
  keySlot: '',
}

/** The models the app has ComfyUI draw with (see src/main/comfyPictures.ts): Anima for anime, Qwen-Image for the rest. */
const COMFY_MODELS = {
  qwen: { id: 'qwen-image-2.1-turbo', name: 'Qwen-Image-2.1 Turbo', guideUrl: COMFYUI.keyUrl },
  anima: { id: 'anima-base-v1.0-turbo', name: 'Anima Turbo', guideUrl: 'https://github.com/ArcAnima/ComfyUI-Anima-Ref-Adapter#quick-start' },
} as const

export function comfyModel(settings: Pick<PictureSettings, 'comfyStyle'>) {
  const key = settings.comfyStyle === 'anime' ? 'anima' : 'qwen'
  return { key, ...COMFY_MODELS[key] } as const
}

/** The address of ComfyUI as it was typed ("192.168.1.20:8188"), made whole. Null when it is not one. */
export function comfyAddress(typed: string): string | null {
  const text = typed.trim()
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
    if (!/^https?:$/.test(url.protocol)) return null
    return url.origin + url.pathname.replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function pictureService(engine: PictureSettings['engine']) {
  if (engine === 'comfyui') return COMFYUI
  if (engine === 'openrouter') return OPENROUTER_IMAGES
  return engine === 'nanogpt' ? NANOGPT_IMAGES : NOVELAI
}

/**
 * Families of models trained on tags ("1girl, blue coat, snow"), known by their name in a
 * catalog: the anime ones made from SDXL, and those of the Danbooru kind. Catalogs do not say it.
 */
const TAG_MODELS = /(?:^|[^a-z])(?:pony|illustrious|noob-?ai|animagine|anima|novelai|nai-diffusion|wai|hassaku|autismmix|counterfeit|anything-?v\d)(?![a-z])/i

/** Whether the model in use reads sentences. NovelAI and the models trained on tags are given keywords. */
export function drawsFromProse(settings: PictureSettings): boolean {
  if (settings.engine === 'comfyui') return comfyModel(settings).key === 'qwen'
  return paidInDollars(settings.engine) && !TAG_MODELS.test(pictureModel(settings))
}

/** How long the description of a picture can be. The user's own ComfyUI is given a detailed one. */
export function pictureTextMax(engine: PictureSettings['engine']): number {
  return engine === 'comfyui' ? 2400 : 1200
}

/** The services with a catalog of models, paid in dollars. NovelAI is paid in Anlas, ComfyUI is the user's. */
export function paidInDollars(engine: PictureSettings['engine']): boolean {
  return engine === 'openrouter' || engine === 'nanogpt'
}

/** Who receives the description and the avatar, in words. */
export function pictureDestination(settings: PictureSettings): string {
  if (settings.engine === 'comfyui') return isLocalAddress(settings.comfyUrl) ? 'ComfyUI on this computer' : `your ComfyUI at ${settings.comfyUrl.replace(/^https?:\/\//, '')}`
  return `${pictureService(settings.engine).name}${paidInDollars(settings.engine) ? ' and its selected provider' : ''}`
}

/** The page with the prices of its image models. */
export function pictureRates(engine: PictureSettings['engine']): string {
  return engine === 'nanogpt' ? 'https://nano-gpt.com/models' : 'https://openrouter.ai/collections/image-models'
}

/** The model that draws, with the service in use. */
export function pictureModel(settings: PictureSettings): string {
  if (settings.engine === 'comfyui') return comfyModel(settings).id
  if (settings.engine === 'openrouter') return settings.openrouterModel
  return settings.engine === 'nanogpt' ? settings.nanogptModel : settings.model
}

/** Only settings that affect the current picture, not choices saved for another service. */
export function pictureSelection(settings: PictureSettings): string {
  if (settings.engine === 'comfyui') return JSON.stringify([settings.engine, settings.comfyUrl, settings.comfyStyle])
  if (settings.engine === 'openrouter') return JSON.stringify([settings.engine, settings.openrouterModel, settings.openrouterStyle])
  if (settings.engine === 'nanogpt') return JSON.stringify([settings.engine, settings.nanogptModel, settings.nanogptStyle])
  return JSON.stringify([settings.engine, settings.model])
}

/**
 * What a picture costs, in Anlas, as open source clients work it out (measured in December
 * 2026: 210 for nine pictures, six of them with a card). `withCard`: drawn from the card's picture too.
 */
export function pictureCost(account: Pick<PictureAccount, 'opus'>, withCard: boolean): number {
  return (account.opus ? 0 : 20) + (withCard ? 5 : 0)
}
