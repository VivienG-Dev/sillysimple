<script setup lang="ts">
import { ArrowLeft, Check, Globe, MessageCircle, Pencil, Play, Plus, Share, Trash2 } from '@lucide/vue'
import { applyMacros } from '@core/prompt/macros'
import { plainLines } from '@core/cards/parseCard'
import type { PackMember, PackScene } from '@shared/types'

// A story pack: who is in it, the scenes they play together, the world they share.
// The same page before and after its characters are added, so that nothing has to be found
// again: "Add to my library" turns into "Play alone" under each one and "Play" on each scene
// (Vivien, 21 December: "faut pouvoir jouer perso séparer au besoin").

const route = useRoute('/packs/[id]')
const router = useRouter()
const packsStore = usePacksStore()
const chatStore = useChatStore()
const settingsStore = useSettingsStore()
const characterEditor = useCharacterEditor()
const charactersStore = useCharactersStore()
const { confirm } = useConfirm()
const toast = useToast()

const pack = computed(() => packsStore.find(route.params.id))
// Removed, or a pack that was only being looked at when the app was reloaded.
watchEffect(() => {
  if (!pack.value) void router.replace('/library')
})

const problem = ref('')
const busy = ref(false)
/** Runs one thing at a time, and says here what went wrong. */
async function attempt(run: () => Promise<void>): Promise<void> {
  if (busy.value) return
  busy.value = true
  problem.value = ''
  try {
    await run()
  } catch (error) {
    problem.value = describeError(error)
  } finally {
    busy.value = false
  }
}

// --- Adding ------------------------------------------------------------------------

/** Members the user does not want, by key. Everyone is taken unless they say otherwise. */
const leftOut = ref<string[]>([])
const taken = computed(() => (pack.value?.members ?? []).filter((member) => !leftOut.value.includes(member.key)))

function toggle(member: PackMember): void {
  leftOut.value = leftOut.value.includes(member.key) ? leftOut.value.filter((key) => key !== member.key) : [...leftOut.value, member.key]
}

const addLabel = computed(() => {
  const count = taken.value.length
  if (count === pack.value?.members.length) return 'Add to my library'
  return count === 0 ? 'Choose someone to add' : `Add ${count} ${count === 1 ? 'character' : 'characters'}`
})

function add(members: PackMember[]): Promise<void> {
  return attempt(async () => {
    await packsStore.add(pack.value!.id, members.map((member) => member.key))
    toast.show(members.length === 1 ? `${members[0]!.name} is in your library` : `${members.length} characters are in your library`)
  })
}

// --- Playing -----------------------------------------------------------------------

function playAlone(member: PackMember): Promise<void> {
  return attempt(async () => {
    const { characterId, chatId } = await window.api.packs.playAlone(pack.value!.id, member.key)
    await chatStore.goTo(characterId, chatId)
    await router.push('/')
  })
}

function play(scene: PackScene, fresh = false): Promise<void> {
  return attempt(async () => {
    const { characterId, chatId } = await window.api.packs.play(pack.value!.id, scene.id, fresh)
    await chatStore.goTo(characterId, chatId)
    await router.push('/')
  })
}

const memberOf = (key: string): PackMember | undefined => pack.value?.members.find((member) => member.key === key)

/** Who a scene still needs: those not in the library, or about to be left out. */
function missing(scene: PackScene): string[] {
  return scene.members.map(memberOf).flatMap((member) => (member && (pack.value!.added ? member.characterId === null : leftOut.value.includes(member.key)) ? [member.name] : []))
}
const together = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** The start of a message, as plain words, with the names in place. */
function startOf(text: string, char: string): string {
  const plain = plainLines(applyMacros(text, { char, user: settingsStore.persona.name })).join(' ').replace(/[*_~`]/g, '')
  return plain.length > 170 ? `${plain.slice(0, 170).replace(/\s+\S*$/, '')}…` : plain
}

// --- The world, sharing, removing --------------------------------------------------

function editPack(): void {
  void router.push({ path: '/packs/make', query: { id: pack.value!.id } })
}
function editWorld(memberKeys: string[], inPack = false): void {
  if (inPack) return editPack()
  const id = memberKeys.map(memberOf).find((member) => member?.characterId)?.characterId
  const character = charactersStore.characters.find((item) => item.id === id)
  if (character) characterEditor.openAtWorld(character)
}
// A character or a world changed in the editor: the pack shows them as they are now.
watch(characterEditor.editing, (now, before) => {
  if (before && !now) void packsStore.load()
})

function share(): Promise<void> {
  return attempt(async () => {
    if (await window.api.packs.share(pack.value!.id)) toast.show('The pack is saved. Send the file to whoever you like.', 4000)
  })
}

async function remove(): Promise<void> {
  const current = pack.value!
  const brought = current.members.filter((member) => member.characterId)
  const option = { label: `Also delete ${brought.length === 1 ? brought[0]!.name : `its ${brought.length} characters`}, with your chats`, checked: false }
  const sure = await confirm({
    title: `Delete “${current.name}”?`,
    message: 'The scenes and the notes of the pack go. Its characters stay in your library, with your chats.',
    confirmLabel: 'Delete the pack',
    ...(!current.own && brought.length > 0 && { option }),
  })
  if (!sure) return
  await attempt(() => packsStore.remove(current.id, option.checked))
}

const tintOf = useCardTints(() =>
  (pack.value?.members ?? []).map((member) => ({
    id: member.characterId ?? member.key,
    name: member.name,
    portraitUrl: member.portraitUrl,
    ...(!member.characterId && { packId: pack.value!.id }),
  })),
)
</script>

<template>
  <div v-if="pack" class="screen">
    <header class="header drag">
      <button type="button" class="back" @click="router.push('/library')"><ArrowLeft :size="15" :stroke-width="2" />Library</button>
    </header>

    <main class="content">
      <section class="banner">
        <div class="banner-text">
          <h1 class="title-serif">{{ pack.name }}</h1>
          <p v-if="pack.line" class="line">{{ pack.line }}</p>
          <p class="by">Story pack{{ pack.author ? ` by ${pack.author}` : pack.own ? ', made by you' : '' }}</p>
          <div class="banner-foot">
            <template v-if="!pack.added">
              <button type="button" class="btn btn-primary add" :disabled="busy || taken.length === 0" @click="add(taken)">
                {{ busy ? 'Adding…' : addLabel }}
              </button>
              <span class="hint">Each one becomes a character of yours, to play alone or together.</span>
            </template>
            <template v-else>
              <button v-if="pack.own" type="button" class="btn" @click="editPack">
                <Pencil :size="14" :stroke-width="2" />Edit
              </button>
              <button type="button" class="btn" :disabled="busy" title="Save the pack as a file, to send to someone" @click="share">
                <Share :size="14" :stroke-width="2" />Share
              </button>
              <button type="button" class="btn btn-ghost" :disabled="busy || chatStore.isBusy" @click="remove">
                <Trash2 :size="14" :stroke-width="2" />Delete
              </button>
            </template>
          </div>
        </div>
        <PackStrip class="faces" :pack="pack" :out="pack.added ? [] : leftOut" />
      </section>

      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <div class="columns">
        <section aria-labelledby="who">
          <div class="heading">
            <h2 id="who" class="title-serif">Characters</h2>
            <span v-if="!pack.added" class="hint">Leave out the ones you don’t want. You can add them later.</span>
            <span v-else class="hint">Each one is in your library, like any other.</span>
          </div>
          <div class="people">
            <article
              v-for="member in pack.members"
              :key="member.key"
              class="person"
              :class="{ out: pack.added ? !member.characterId : leftOut.includes(member.key) }"
              :style="tintOf(member.characterId ?? member.key)"
            >
              <span class="portrait title-serif" :style="{ background: avatarColors(member.name).portraitBg, color: avatarColors(member.name).fg }">
                <img v-if="member.portraitUrl" :src="member.portraitUrl" alt="" draggable="false" />
                <template v-else>{{ initials(member.name) }}</template>
              </span>
              <div class="person-body">
                <h3>{{ member.name }}</h3>
                <p v-if="member.tagline" class="tagline">{{ member.tagline }}</p>
                <p v-if="member.firstMessage" class="opening">{{ startOf(member.firstMessage, member.name) }}</p>
                <div class="person-foot">
                  <span class="hint">{{ member.openings > 1 ? `${member.openings} openings` : '' }}</span>
                  <button
                    v-if="!pack.added"
                    type="button"
                    class="btn btn-small"
                    :aria-pressed="!leftOut.includes(member.key)"
                    :aria-label="`Take ${member.name}`"
                    @click="toggle(member)"
                  >
                    <Check v-if="!leftOut.includes(member.key)" :size="13" :stroke-width="2.4" />{{ leftOut.includes(member.key) ? 'Left out' : 'Taking' }}
                  </button>
                  <button v-else-if="member.characterId" type="button" class="btn btn-small btn-primary" :aria-label="`Play with ${member.name} alone`" @click="playAlone(member)">
                    Play alone
                  </button>
                  <button v-else type="button" class="btn btn-small" :disabled="busy" :aria-label="`Add ${member.name}`" @click="add([member])">
                    <Plus :size="13" :stroke-width="2.2" />Add
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>

        <div class="side">
          <section v-if="pack.scenes.length > 0" aria-labelledby="together">
            <div class="heading">
              <h2 id="together" class="title-serif">Together</h2>
              <span class="hint">Scenes to start from</span>
            </div>
            <div class="box scenes">
              <div v-for="scene in pack.scenes" :key="scene.id" class="scene" :class="{ out: missing(scene).length > 0 }">
                <div class="scene-text">
                  <p class="scene-title">{{ scene.title || 'A scene' }}</p>
                  <p class="scene-start">{{ startOf(scene.text, memberOf(scene.members[0]!)?.name ?? '') }}</p>
                  <p class="scene-who">
                    {{ missing(scene).length > 0 ? `Needs ${together(missing(scene))}` : together(scene.members.map((key) => memberOf(key)?.name ?? '').filter(Boolean)) }}
                  </p>
                </div>
                <div v-if="pack.added && missing(scene).length === 0" class="scene-actions">
                  <button type="button" class="btn btn-small btn-primary" :disabled="busy" :aria-label="`${scene.started ? 'Continue' : 'Play'} ${scene.title}`" @click="play(scene)">
                    <component :is="scene.started ? MessageCircle : Play" :size="13" :stroke-width="2" :fill="scene.started ? 'none' : 'currentColor'" />{{ scene.started ? 'Continue' : 'Play' }}
                  </button>
                  <button v-if="scene.started" type="button" class="again" :disabled="busy" @click="play(scene, true)">Start again</button>
                </div>
              </div>
            </div>
          </section>

          <section v-if="pack.worlds.length > 0" aria-labelledby="world">
            <div class="heading"><h2 id="world" class="title-serif">What they know</h2></div>
            <div class="box">
              <div v-for="world in pack.worlds" :key="world.name" class="world">
                <Globe :size="16" :stroke-width="1.8" />
                <div class="scene-text">
                  <p class="scene-title">{{ world.name }}</p>
                  <p class="scene-start">
                    {{ world.notes }} {{ world.notes === 1 ? 'note' : 'notes' }} {{ world.inPack ? 'known, in this story only, by' : 'shared by' }} {{ together(world.members.map((key) => memberOf(key)?.name ?? '').filter(Boolean)) }}
                  </p>
                  <p v-if="world.topics.length > 0" class="scene-who">{{ world.topics.join(', ') }}</p>
                </div>
                <button v-if="world.members.some((key) => memberOf(key)?.characterId)" type="button" class="btn btn-small" :aria-label="`Edit ${world.name}`" @click="editWorld(world.members, world.inPack)">Edit</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.screen {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.header {
  height: var(--titlebar-height);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 0 24px;
}
.back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px 0 10px;
  background: none;
  border: none;
  border-radius: var(--radius-pill);
  color: var(--text-muted);
  font-weight: 500;
}
.back:hover {
  background: var(--bg-button);
  color: var(--text);
}
.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 4px 32px 32px;
  overflow-y: auto;
}
.content > * {
  flex-shrink: 0;
}

.banner {
  display: flex;
  min-height: 230px;
  background: var(--bg-card);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-panel);
  overflow: hidden;
}
.banner-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 26px 30px;
}
h1 {
  font-size: 44px;
  line-height: 1.05;
  overflow-wrap: anywhere;
}
.line {
  max-width: 480px;
  margin-top: 10px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-soft);
}
.by {
  margin-top: 8px;
  color: var(--text-dim);
}
.banner-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: auto;
  padding-top: 18px;
}
.add {
  height: 42px;
  padding: 0 22px;
  font-size: 14px;
  font-weight: 600;
}
.faces {
  flex: 0 0 42%;
}
.hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-dim);
}
.problem {
  color: var(--danger-text);
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, 380px);
  gap: 28px;
  align-items: start;
}
.heading {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-bottom: 12px;
}
h2 {
  font-size: 23px;
}
.people {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 14px;
}
.person {
  display: flex;
  min-height: 196px;
  background: var(--card-bg, var(--bg-card));
  border: 1px solid var(--card-line, var(--border-field));
  border-radius: var(--radius-xl);
  overflow: hidden;
}
.person.out .portrait,
.person.out h3,
.person.out .tagline,
.person.out .opening,
.scene.out .scene-title,
.scene.out .scene-start {
  opacity: 0.45;
}
.portrait {
  position: relative;
  flex: 0 0 118px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 34px;
}
.portrait img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
}
.person-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 13px 14px 12px;
}
h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 19px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--card-name, var(--text));
}
.tagline,
.opening {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tagline {
  -webkit-line-clamp: 2;
  line-clamp: 2;
  margin-top: 4px;
  font-size: 12px;
  color: var(--card-text, var(--text-muted));
}
.opening {
  -webkit-line-clamp: 3;
  line-clamp: 3;
  margin: 9px 0 10px;
  font-family: var(--font-prose);
  font-size: 14.5px;
  font-style: italic;
  line-height: 1.4;
  color: var(--text-prose);
}
.person-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
}

.side {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.box {
  padding: 2px 16px;
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-xl);
}
.scene,
.world {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 13px 0;
}
.scene + .scene,
.world + .world {
  border-top: 1px solid var(--border);
}
.world svg {
  flex-shrink: 0;
  align-self: flex-start;
  margin-top: 1px;
  color: var(--accent-soft);
}
.scene-text {
  flex: 1;
  min-width: 0;
}
.scene-title {
  font-size: 14px;
  font-weight: 600;
}
.scene-start {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--text-muted);
}
.scene-who {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-soft);
}
.scene-actions {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.again {
  padding: 0;
  background: none;
  border: none;
  font-size: 11.5px;
  color: var(--text-dim);
}
.again:hover {
  color: var(--text);
}
@media (max-width: 1120px) {
  .people {
    grid-template-columns: 1fr;
  }
}
</style>
