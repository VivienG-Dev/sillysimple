import { FoldVertical, Hourglass, Repeat, Theater, UnfoldVertical, UserX } from '@lucide/vue'
import type { Component } from 'vue'
import type { ReplyProblem } from '@shared/types'

// "Something's off", in the user's words (what the model is told is in
// src/core/prompt/problems.ts).

export interface ProblemChoice {
  id: ReplyProblem
  icon: Component
  /** What is wrong, as one would say it. */
  label: string
  hint: string
  /** What was done about it, once the reply is written again. */
  done: string
  /** The habit the chat keeps to from then on, on its small label. */
  kept: string
}

export const PROBLEM_CHOICES: readonly ProblemChoice[] = [
  { id: 'puppets', icon: UserX, label: 'It speaks for me', hint: 'It writes what you say, do or feel', done: 'Written again without speaking for you.', kept: 'Never speaks for me' },
  { id: 'repeats', icon: Repeat, label: 'It repeats itself', hint: 'The same words, gestures or openings come back', done: 'Written again without the phrases that kept coming back.', kept: 'No repeating' },
  { id: 'character', icon: Theater, label: "It's out of character", hint: 'The character would not say or do this', done: 'Written again, closer to who the character is.', kept: 'Stays in character' },
  { id: 'passive', icon: Hourglass, label: 'Nothing happens', hint: 'The character waits for you to do everything', done: 'Written again so that something happens.', kept: 'Moves the story' },
  { id: 'short', icon: UnfoldVertical, label: "It's too short", hint: 'Longer replies, in this chat', done: 'Written again, longer.', kept: 'Longer replies' },
  { id: 'long', icon: FoldVertical, label: "It's too long", hint: 'Shorter replies, in this chat', done: 'Written again, shorter.', kept: 'Shorter replies' },
]

export function problemChoice(id: ReplyProblem): ProblemChoice {
  return PROBLEM_CHOICES.find((choice) => choice.id === id)!
}
