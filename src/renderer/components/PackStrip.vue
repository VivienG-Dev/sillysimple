<script setup lang="ts">
import type { PackMember, StoryPack } from '@shared/types'

// The face of a story pack: its cover, or everyone in it side by side. `out`: the keys of
// those left out, shown faded.

const props = withDefaults(defineProps<{ pack: Pick<StoryPack, 'coverUrl' | 'members'>; out?: string[]; letters?: number }>(), { out: () => [], letters: 34 })
/** More than that would be slivers. */
const MOST = 6
const faces = computed<PackMember[]>(() => props.pack.members.slice(0, MOST))
</script>

<template>
  <div class="strip" aria-hidden="true">
    <img v-if="pack.coverUrl" class="cover" :src="pack.coverUrl" alt="" draggable="false" />
    <template v-else>
      <span
        v-for="member in faces"
        :key="member.key"
        class="face title-serif"
        :class="{ out: out.includes(member.key) }"
        :style="{ background: avatarColors(member.name).portraitBg, color: avatarColors(member.name).fg, fontSize: `${letters}px` }"
      >
        <img v-if="member.portraitUrl" :src="member.portraitUrl" alt="" draggable="false" />
        <template v-else>{{ initials(member.name) }}</template>
      </span>
    </template>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  overflow: hidden;
}
.face {
  flex: 1;
  min-width: 0;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: opacity 0.15s;
}
.face.out {
  opacity: 0.25;
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
}
.cover {
  position: static;
}
</style>
