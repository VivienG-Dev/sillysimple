import type { ChatMessage, PictureAccount } from '@shared/types'
import { pictureCost } from '@shared/providers'

// Pictures of the chat. The user asks for one on a message: the chat model says what there
// is to see, the user reads it (and what it costs), then has it drawn. One at a time.

interface PictureDraft {
  chatId: string
  messageId: string
  requestId: string
  /**
   * describing: the model is saying what to draw
   * ready:      the user reads it, changes it, and draws or not
   * drawing:    NovelAI is at work
   */
  phase: 'describing' | 'ready' | 'drawing'
  /** The keywords, open to the user. */
  text: string
  withCard: boolean
  error: string
}

export const usePicturesStore = defineStore('pictures', () => {
  const settingsStore = useSettingsStore()
  const chatStore = useChatStore()

  const enabled = computed(() => settingsStore.settings.picture.engine === 'novelai')

  /** What the account has left. Null: not known (yet). */
  const account = ref<PictureAccount | null>(null)
  const draft = ref<PictureDraft | null>(null)

  /** What the picture being prepared costs, in Anlas. Null while the account is not known. */
  const cost = computed(() => (account.value && draft.value ? pictureCost(account.value, draft.value.withCard) : null))
  const tooDear = computed(() => cost.value !== null && account.value !== null && account.value.anlas < cost.value)

  async function open(chatId: string, messageId: string): Promise<void> {
    if (draft.value?.phase === 'drawing') return
    if (draft.value?.messageId === messageId) return close()
    close()
    void window.api.pictures.check().then((status) => {
      account.value = status.ok ? status.account : null
      if (!status.ok && draft.value?.messageId === messageId) draft.value.error = status.error
    })
    await describe(chatId, messageId)
  }

  async function describe(chatId: string, messageId: string): Promise<void> {
    const requestId = crypto.randomUUID()
    draft.value = { chatId, messageId, requestId, phase: 'describing', text: '', withCard: true, error: '' }
    const said = await window.api.pictures.describe({ requestId, chatId, messageId })
    if (draft.value?.requestId !== requestId) return // Closed, or asked again meanwhile.
    draft.value = { ...draft.value, phase: 'ready', text: said.text, withCard: said.withCard, error: said.error ?? draft.value.error }
  }

  /** Has the model say it again. */
  function describeAgain(): void {
    if (draft.value?.phase === 'ready') void describe(draft.value.chatId, draft.value.messageId)
  }

  function close(): void {
    if (draft.value?.phase === 'drawing') return // Paid for: it is waited for.
    if (draft.value?.phase === 'describing') window.api.chat.cancel(draft.value.requestId)
    draft.value = null
  }

  async function draw(): Promise<void> {
    const asked = draft.value
    if (asked?.phase !== 'ready' || !asked.text.trim()) return
    draft.value = { ...asked, phase: 'drawing', error: '' }
    const outcome = await window.api.pictures.draw({ chatId: asked.chatId, messageId: asked.messageId, text: asked.text })
    if (outcome.status === 'error') {
      draft.value = { ...asked, error: outcome.error }
      return
    }
    account.value = outcome.account
    draft.value = null
    show(outcome.message)
  }

  async function remove(messageId: string, pictureId: string): Promise<void> {
    show(await window.api.pictures.remove(messageId, pictureId))
  }

  /** The pictures of a message as they are now saved, if its chat is on screen. */
  function show(saved: ChatMessage): void {
    const message = chatStore.messages.find((item) => item.id === saved.id)
    if (message) message.pictures = saved.pictures
  }

  return { enabled, account, draft, cost, tooDear, open, describeAgain, close, draw, remove }
})
