import type { ChatMessage, PictureQuote } from '@shared/types'
import { drawsFromProse, pictureSelection, pictureService } from '@shared/providers'

interface PictureDraft {
  chatId: string
  messageId: string
  requestId: string
  phase: 'describing' | 'ready' | 'drawing'
  text: string
  withCard: boolean
  selection: string
  quote: PictureQuote | null
  error: string
}

export const usePicturesStore = defineStore('pictures', () => {
  const settingsStore = useSettingsStore()
  const chatStore = useChatStore()
  const toast = useToast()
  const enabled = computed(() => settingsStore.settings.picture.engine !== 'off')
  const prose = computed(() => drawsFromProse(settingsStore.settings.picture))
  const service = computed(() => pictureService(settingsStore.settings.picture.engine).name)
  const draft = ref<PictureDraft | null>(null)
  const pricing = ref(false)
  let priceVersion = 0
  /** What the last check said, to take it away once a new one goes well. */
  let priceError = ''
  const stale = computed(() => !!draft.value && draft.value.selection !== pictureSelection(settingsStore.settings.picture))
  const tooDear = computed(() => {
    const quote = draft.value?.quote
    return !!quote && quote.balance !== null && ((quote.currency === 'usd' && quote.balance <= 0) || (quote.amount !== null && quote.balance < quote.amount))
  })

  async function open(chatId: string, messageId: string): Promise<void> {
    if (draft.value?.phase === 'drawing') return
    if (draft.value?.messageId === messageId) return close()
    close()
    await describe(chatId, messageId)
  }

  async function describe(chatId: string, messageId: string): Promise<void> {
    ++priceVersion
    pricing.value = false
    const requestId = crypto.randomUUID()
    draft.value = { chatId, messageId, requestId, phase: 'describing', text: '', withCard: true, selection: pictureSelection(settingsStore.settings.picture), quote: null, error: '' }
    try {
      const said = await window.api.pictures.describe({ requestId, chatId, messageId })
      if (draft.value?.requestId !== requestId) return
      draft.value = { ...draft.value, phase: 'ready', text: said.text, withCard: said.withCard, selection: said.selection ?? draft.value.selection, error: said.error ?? '' }
      await refreshPrice()
    } catch (error) {
      if (draft.value?.requestId === requestId) draft.value = { ...draft.value, phase: 'ready', error: error instanceof Error ? error.message : 'The picture could not be prepared.' }
    }
  }

  async function refreshPrice(): Promise<void> {
    const asked = draft.value
    if (!asked || asked.phase !== 'ready' || stale.value) return
    const version = ++priceVersion
    pricing.value = true
    try {
      const outcome = await window.api.pictures.quote(asked.withCard)
      if (draft.value?.requestId !== asked.requestId || version !== priceVersion) return
      if (!outcome.ok) draft.value.error = priceError = outcome.error
      else if (outcome.quote.selection === asked.selection) {
        draft.value.quote = outcome.quote
        if (draft.value.error === priceError) draft.value.error = ''
      }
      else draft.value.error = 'The image settings changed. Use Describe again to prepare the new picture.'
    } catch {
      if (draft.value?.requestId === asked.requestId && version === priceVersion) draft.value.error = 'The price could not be checked. Try Check price again.'
    } finally {
      if (version === priceVersion) pricing.value = false
    }
  }

  function describeAgain(): void {
    if (draft.value?.phase === 'ready') void describe(draft.value.chatId, draft.value.messageId)
  }

  function close(): void {
    if (draft.value?.phase === 'drawing') return
    if (draft.value?.phase === 'describing') window.api.chat.cancel(draft.value.requestId)
    ++priceVersion
    pricing.value = false
    draft.value = null
  }

  async function draw(): Promise<void> {
    const asked = draft.value
    if (asked?.phase !== 'ready' || !asked.text.trim() || !asked.quote || stale.value || tooDear.value || pricing.value) return
    draft.value = { ...asked, phase: 'drawing', error: '' }
    try {
      const outcome = await window.api.pictures.draw({ chatId: asked.chatId, messageId: asked.messageId, text: asked.text, quote: toPlain(asked.quote) })
      if (outcome.status === 'error') {
        draft.value = { ...asked, error: outcome.error }
        return
      }
      draft.value = null
      show(outcome.message)
      if (outcome.costUsd !== undefined) toast.show(`Picture created · $${outcome.costUsd.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`)
    } catch (error) {
      console.error('[picture] no answer:', error)
      draft.value = { ...asked, error: 'The result could not be received. Check the image service before retrying; the request may have been charged.' }
    }
  }

  async function remove(messageId: string, pictureId: string): Promise<void> {
    show(await window.api.pictures.remove(messageId, pictureId))
  }

  function show(saved: ChatMessage): void {
    const message = chatStore.messages.find((item) => item.id === saved.id)
    if (message) message.pictures = saved.pictures
  }

  return { enabled, prose, service, draft, pricing, stale, tooDear, open, describeAgain, refreshPrice, close, draw, remove }
})
