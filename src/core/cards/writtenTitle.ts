// A small model sometimes copies the instruction in place of an answer: every scene was
// called "a few plain words", which is what the title was asked to be (22 December). The
// instructions no longer hold words that read like a title; these are for what was written
// before, and for the next model that does it.
const COPIED = ['a few plain words', 'title', 'the title', 'name of the scene', 'the name of the scene', 'a title', 'separated by commas']

/** A title or a keyword as the model wrote it, without what is around it. Empty when it only repeats the instruction. */
export function writtenTitle(text: string): string {
  const clean = text.replace(/^["“”*_<[(\s]+|["“”*_.>\])\s]+$/g, '').slice(0, 80)
  return COPIED.includes(clean.toLowerCase()) ? '' : clean
}
