// A short message at the top of the window that goes away by itself: "Mara is saved".
// For what the user just did and should see done, not for problems (those stay where they
// happened). Shown by <AppToast />, mounted once in App.vue.
//
//   const toast = useToast()
//   toast.show('Mara is saved')

const current = ref<{ id: number; text: string } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let count = 0

export function useToast() {
  function show(text: string, ms = 2600): void {
    clearTimeout(timer)
    current.value = { id: ++count, text }
    timer = setTimeout(() => (current.value = null), ms)
  }
  return { current, show }
}
