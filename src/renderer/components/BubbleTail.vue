<script setup lang="ts">
// The tail of a speech bubble: sweeps from the side of the bubble down to a point beside
// it, on the left, or on the right with `right`. It covers the corner it comes out of, so
// bubble and tail read as one shape. `color` is the line, `fill` the inside; both come from
// the bubble, which is the box this is placed in.
//
// Its base is a CSS border on a box as tall as the bubble, not a drawn line: the browser
// rounds borders and boxes to whole screen pixels, drawings not, and the bubble's line and
// the tail's would meet with a step.
defineProps<{ right?: boolean }>()
</script>

<template>
  <span class="bubble-tail" :class="{ right }" aria-hidden="true">
    <svg width="33" height="29" viewBox="0 0 33 29">
      <path d="M19.5 1C18.5 15 11 23.5 0 29H33V1Z" />
      <path d="M19.5 1C18.5 15 11 23.5 0 29" fill="none" stroke="currentColor" />
    </svg>
  </span>
</template>

<style scoped>
.bubble-tail {
  position: absolute;
  inset: 0 auto 0 -19px;
  width: 33px;
  border-bottom: 1px solid currentColor;
}
.bubble-tail.right {
  inset: 0 -19px 0 auto;
}
svg {
  position: absolute;
  left: 0;
  bottom: 0;
}
.right svg {
  transform: scaleX(-1);
}
</style>
