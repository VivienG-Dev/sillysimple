<script setup lang="ts">
import { Globe, Plus, Trash2, X } from '@lucide/vue'
import type { Character, WorldDraft } from '@shared/types'

// "Shared world" in the Lorebook tab of the character editor: notes several characters
// know, written once (see src/main/worlds.ts). It must be plain to someone who never
// heard of a lorebook (Vivien, 21 December: "faut que ce soit facile à comprendre"), so:
// a sentence that says what a world is, two ways in (a new one, or one that exists),
// then its name, who is in it with their faces, and its notes.
//
// Like the rest of the editor it works on a copy: nothing is saved until Save.

const world = defineModel<WorldDraft | null>({ required: true })
const props = defineProps<{
  /** The character in the editor; null when it is not saved yet. */
  selfId: string | null
  selfName: string
  /** The picture of the character in the editor, if any. */
  selfPicture?: string
}>()

/** The world was deleted, at once: there is nothing left to save or to take back. */
const emit = defineEmits<{ deleted: [] }>()

const charactersStore = useCharactersStore()
const worldsStore = useWorldsStore()
const { confirm } = useConfirm()

const self = computed(() => props.selfName.trim() || 'This character')
const others = computed(() => charactersStore.ordered.filter((character) => character.id !== props.selfId))
const members = computed(() => others.value.filter((character) => world.value?.members.includes(character.id)))
const outside = computed(() => others.value.filter((character) => !world.value?.members.includes(character.id)))
const names = (list: Character[]): string => list.map((character) => character.name).join(', ')

/** "Lyra, Quill" or "Nobody yet": who is in a world one could join. */
function whoIsIn(worldId: string): string {
  return names(others.value.filter((character) => character.worldId === worldId)) || 'Nobody in it yet'
}

function create(): void {
  world.value = { id: null, name: `${self.value}'s world`, entries: [], members: [] }
}

function join(worldId: string): void {
  const found = worldsStore.find(worldId)
  if (found) world.value = worldDraftOf(found, others.value)
}

/** In another world already: choosing them moves them here. */
function optionLabel(character: Character): string {
  const now = worldsStore.find(character.worldId)
  return now && now.id !== world.value?.id ? `${character.name} (leaves ${now.name})` : character.name
}

function addMember(event: Event): void {
  const select = event.target as HTMLSelectElement
  if (world.value && select.value) world.value.members = [...world.value.members, select.value]
  select.value = ''
}
function removeMember(id: string): void {
  if (world.value) world.value.members = world.value.members.filter((member) => member !== id)
}

async function leave(): Promise<void> {
  const current = world.value
  if (!current) return
  // A world that was never saved goes with the character who leaves it.
  if (current.id === null && current.entries.some((entry) => entry.content.trim())) {
    const gone = await confirm({
      title: 'Leave this new world?',
      message: `“${current.name}” has not been saved yet: its notes will be lost.`,
      confirmLabel: 'Leave it',
    })
    if (!gone) return
  }
  world.value = null
}

async function removeWorld(): Promise<void> {
  const current = world.value
  if (!current?.id) return
  const sure = await confirm({
    title: `Delete “${current.name}”?`,
    message:
      `${members.value.length ? `${names([...members.value])} and ${self.value} stay, but` : `${self.value} stays, but`} ` +
      'no longer know what is in it. This happens now, without waiting for Save. The world goes to the trash of your computer.',
    confirmLabel: 'Delete world',
  })
  if (!sure) return
  await worldsStore.remove(current.id)
  world.value = null
  emit('deleted')
}
</script>

<template>
  <div class="world">
    <!-- No world yet: what it is, and the two ways in -->
    <template v-if="!world">
      <div class="intro">
        <span v-if="worldsStore.worlds.length === 0" class="intro-icon"><Globe :size="22" :stroke-width="1.8" /></span>
        <p class="intro-title">Do your characters share a place?</p>
        <p class="intro-text">
          Give them a world. You write its places, its people and what happened there once, and everyone in it knows. Change
          a note, and it changes for all of them.
        </p>
        <button type="button" class="btn btn-primary" @click="create"><Plus :size="14" :stroke-width="2" />Create a world</button>
      </div>
      <div v-if="worldsStore.worlds.length > 0" class="join">
        <p class="label">Or join one you have</p>
        <button v-for="item in worldsStore.worlds" :key="item.id" type="button" class="join-item" @click="join(item.id)">
          <Globe :size="16" :stroke-width="1.8" />
          <span class="join-text">
            <span class="join-name">{{ item.name }}</span>
            <span class="join-who">{{ whoIsIn(item.id) }} · {{ item.entries.length }} {{ item.entries.length === 1 ? 'note' : 'notes' }}</span>
          </span>
        </button>
      </div>
    </template>

    <template v-else>
      <label class="name-field">
        <span class="label">Name of the world</span>
        <input v-model="world.name" class="field name" type="text" maxlength="80" placeholder="The Cinder Sea" />
      </label>

      <div>
        <p class="label">Who is in it</p>
        <div class="people">
          <span class="person"><CharacterAvatar :name="self" :src="selfPicture" :size="24" round />{{ self }}</span>
          <span v-for="character in members" :key="character.id" class="person">
            <CharacterAvatar :name="character.name" :src="character.portraitUrl" :size="24" round />{{ character.name }}
            <button type="button" :aria-label="`Take ${character.name} out of this world`" title="Take out of this world" @click="removeMember(character.id)">
              <X :size="12" :stroke-width="2.4" />
            </button>
          </span>
          <select v-if="outside.length > 0" class="add-person" aria-label="Add a character to this world" @change="addMember">
            <option value="" selected>+ Add a character</option>
            <option v-for="character in outside" :key="character.id" :value="character.id">{{ optionLabel(character) }}</option>
          </select>
        </div>
      </div>

      <div class="notes">
        <p class="label">What everyone in it knows</p>
        <slot />
      </div>

      <div class="ways-out">
        <button type="button" class="way-out" @click="leave">{{ self }} leaves this world</button>
        <button v-if="world.id" type="button" class="way-out danger" @click="removeWorld">
          <Trash2 :size="12" :stroke-width="2" />Delete this world
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.world {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.label {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
}

.intro {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 22px 24px;
  background: var(--bg-sunken);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-lg);
  text-align: center;
}
.intro-icon {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  background: var(--accent-bg);
  border-radius: 50%;
  color: var(--accent-soft);
}
.intro-title {
  font-family: var(--font-display);
  font-size: 19px;
  color: var(--text);
}
.intro-text {
  max-width: 440px;
  margin-bottom: 8px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-muted);
}

.join {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.join .label {
  margin: 0;
}
.join-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: var(--bg-panel);
  border: 1px solid var(--border-field);
  border-radius: var(--radius-md);
  text-align: left;
}
.join-item:hover {
  border-color: var(--border-hover);
}
.join-item svg {
  flex-shrink: 0;
  color: var(--accent-soft);
}
.join-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.join-name {
  font-weight: 600;
  color: var(--text);
}
.join-who {
  font-size: 12px;
  color: var(--text-faint);
}

.name-field {
  display: flex;
  flex-direction: column;
}
.name {
  height: 38px;
  font-family: var(--font-display);
  font-size: 18px;
}

.people {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.person {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 240px;
  height: 34px;
  padding: 0 12px 0 5px;
  overflow: hidden;
  background: var(--bg-button);
  border-radius: var(--radius-pill);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.person button {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  margin-right: -6px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: var(--text-muted);
}
.person button:hover {
  background: var(--bg-selected);
  color: var(--text);
}
.add-person {
  height: 34px;
  max-width: 200px;
  padding: 0 12px;
  background: transparent;
  border: 1px dashed var(--border-hover);
  border-radius: var(--radius-pill);
  color: var(--text-soft);
  font-size: 13px;
}
.add-person option {
  background: var(--bg-panel);
  color: var(--text);
}

.ways-out {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  padding-top: 4px;
}
.way-out {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0;
  background: none;
  border: none;
  font-size: 12px;
  color: var(--text-muted);
}
.way-out:hover {
  color: var(--text);
}
.way-out.danger:hover {
  color: var(--danger-text);
}
</style>
