import { describe, expect, it } from 'vitest'
import { namedIn, speakingOrder } from './turns'

const maren = { id: 'm', name: 'Maren Kell' }
const poppy = { id: 'p', name: 'Poppy Fenwick' }
const ashby = { id: 'a', name: 'Commodore Ashby' }
const all = [maren, poppy, ashby]

describe('who a message names', () => {
  it('puts who it speaks to before who it is about', () => {
    expect(namedIn('Poppy, what do you think of Maren?', all)).toEqual(['p', 'm'])
    expect(namedIn('What do you think of Maren, Poppy?', all)).toEqual(['p', 'm'])
    expect(namedIn('*I look at Maren.* "And you, Ashby?"', all)).toEqual(['a', 'm'])
    expect(namedIn('hey poppy!', all)).toEqual(['p'])
    expect(namedIn('*I turn to Ashby and wait*', all)).toEqual(['a'])
  })

  it('hears a name said without a comma, whoever was looked at before', () => {
    const house = [{ id: 'c', name: 'Camille' }, { id: 'y', name: 'Yumi Mogari' }]
    const message = '"You act like the head of the house haha, that\'s cute" dean looked at Camille then Yumi "but you know she will soon discover things....right Yumi Mogari?"'
    expect(namedIn(message, house)).toEqual(['y', 'c'])
    // The card may only have the first name.
    expect(namedIn(message, [house[0]!, { id: 'y', name: 'Yumi' }])).toEqual(['y', 'c'])
    expect(namedIn('*Dean looks at Camille then Yumi* "Well?"', house)).toEqual(['y', 'c'])
    expect(namedIn('*Dean looks at Yumi* "Tell me about Camille?"', house)).toEqual(['c', 'y'])
    for (const text of ['thank you Yumi!', 'yumi', 'hey mogari', 'YUMI!', '"you ok?" dean asked yumi']) expect(namedIn(text, house)).toEqual(['y'])
    for (const text of ['yumi what do you think of camille', 'what do you think of camille yumi?', '"do you like camille?" he asked yumi', '"camille is late" dean said to yumi']) expect(namedIn(text, house)).toEqual(['y', 'c'])
  })

  it('is not fooled by a title, part of a word, or a name two of them share', () => {
    expect(namedIn('Commodore! The poppyseed is burning.', all)).toEqual([])
    const twins = [{ id: '1', name: 'Kate Moss' }, { id: '2', name: 'Kate (hot version)' }]
    expect(namedIn('Kate, look!', twins)).toEqual([])
    expect(namedIn('Moss, look!', twins)).toEqual(['1'])
    expect(namedIn('*I nod at Maren* "What do you make of Poppy?"', [{ id: 'y', name: 'Yara of the Teeth' }, maren, poppy])).toEqual(['m', 'p'])
    expect(namedIn('"Maren, what do you make of Poppy?"', [{ id: 'y', name: 'Yara of the Teeth' }, poppy, maren])).toEqual(['m', 'p'])
  })
})

describe('the order of the answers', () => {
  it('begins with whoever is asked, and the others follow', () => {
    expect(speakingOrder(all, 'm', 'Poppy, are you all right?')).toEqual(['p', 'm', 'a'])
  })

  it('begins with whoever spoke last when nobody is named, so the first is not always the same', () => {
    expect(speakingOrder(all, 'm', 'I see.')).toEqual(['m', 'p', 'a'])
    expect(speakingOrder(all, 'a', 'I see.')).toEqual(['a', 'm', 'p'])
    expect(speakingOrder(all, 'p', 'I see.')).toEqual(['p', 'a', 'm'])
  })

  it('lets the others go on when the user says nothing, and starts from the first in a new chat', () => {
    expect(speakingOrder(all, 'm')).toEqual(['p', 'a', 'm'])
    expect(speakingOrder(all, null, 'Hello.')).toEqual(['m', 'p', 'a'])
  })
})
