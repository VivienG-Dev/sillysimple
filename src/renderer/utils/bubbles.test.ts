import { describe, expect, it } from 'vitest'
import { isMostlyTold, messageParts, tellsApart } from './bubbles'

/** "said: …" and "told: …", without the tags: what goes where. */
const read = (text: string, options = {}): string[] =>
  messageParts(text, options).map(({ kind, html }) => `${kind}: ${html.replace(/<\/p><p>/g, ' / ').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"')}`)

describe('messageParts, with quotes', () => {
  it('puts what is said in bubbles and leaves the telling outside', () => {
    expect(read('She waves. "Hi there." The door closes.\n\n“Oh no.”')).toEqual([
      'told: She waves.',
      'said: "Hi there."',
      'told: The door closes.',
      'said: “Oh no.”',
    ])
    expect(read('Elle attend. « Non. »')).toEqual(['told: Elle attend.', 'said: « Non. »'])
  })

  it('keeps a few words between two pieces of speech in the bubble, marked', () => {
    const parts = messageParts('"Heavy," he repeats, "by a box."')
    expect(parts).toEqual([{ kind: 'said', html: '<p>&quot;Heavy,&quot;<span class="aside"> he repeats, </span>&quot;by a box.&quot;</p>' }])
  })

  it('goes on in the same bubble after "she says."', () => {
    expect(read('"You found the stairs," she says. "Most people stop at the door."')).toEqual([
      'said: "You found the stairs," she says. "Most people stop at the door."',
    ])
  })

  it('keeps the end of the sentence with the speech, and what follows it outside', () => {
    expect(read('"Come on," she says, already leaving. The broom tilts toward the edge.')).toEqual([
      'said: "Come on," she says, already leaving.',
      'told: The broom tilts toward the edge.',
    ])
    expect(read('"Come on," *she says. The broom tilts.*')).toEqual(['said: "Come on," she says. The broom tilts.'])
  })

  it('cuts at a sentence of its own between two pieces of speech', () => {
    expect(read('"Hey." She knocks on the crate. "Is he heavy?"')).toEqual(['said: "Hey."', 'told: She knocks on the crate.', 'said: "Is he heavy?"'])
  })

  it('never takes a word out of a bubble, nor puts one in, as the reply is written', () => {
    const reply = 'She waves. "Heavy," he repeats, "by a box." He lifts one heel. "And I do not sit," he adds. The box growls.'
    const bubbles = (length: number): string[] => read(reply.slice(0, length), { streaming: true }).filter((part) => part.startsWith('said'))
    for (let length = 1; length < reply.length; length++) {
      const [now, next] = [bubbles(length), bubbles(length + 1)]
      now.forEach((bubble, index) => expect(next[index]?.startsWith(bubble.trimEnd())).toBe(true))
    }
  })

  it('does not take quotes around a word for speech', () => {
    expect(read('He says it as others say the word "tax" on a Monday. "Never."')).toEqual([
      'told: He says it as others say the word "tax" on a Monday.',
      'said: "Never."',
    ])
  })

  it('keeps speech that runs over several paragraphs in bubbles, its quote open', () => {
    expect(read('"First, the list.\n\n"Second, the parcel."')).toEqual(['said: "First, the list.', 'said: "Second, the parcel."'])
  })

  it('puts a name before what is said in the bubble', () => {
    expect(read('Kara: "You came."')).toEqual(['said: Kara: "You came."'])
  })

  it('never cuts inside a tag', () => {
    for (const { html } of messageParts('*She whispers "come here." and waves.* "Now."\n\n**"Stop."** he shouts.')) {
      expect((html.match(/<(em|strong|span)\b/g) ?? []).length).toBe((html.match(/<\/(em|strong|span)>/g) ?? []).length)
    }
  })
})

describe('messageParts, with `thoughts`', () => {
  it('takes prose around thoughts as told, written or being written', () => {
    const text = 'My heart flutters. `I hope she stays.` I look down.'
    expect(read(text)).toEqual(['told: My heart flutters. I hope she stays. I look down.'])
    expect(read(text, { streaming: true, plainTalker: true })).toEqual(read(text))
    expect(messageParts(text)[0]!.html).toContain('<em class="thought">I hope she stays.</em>')
    expect(tellsApart(text)).toBe(true)
  })

  it('leaves them outside the bubbles', () => {
    expect(read('She nods. `He knows.` "Fine."')).toEqual(['told: She nods. He knows.', 'said: "Fine."'])
    expect(read('*nods* `He knows.` Fine.')).toEqual(['told: nods', 'told: He knows.', 'said: Fine.'])
  })

  it('leaves a single quoted word alone', () => {
    expect(read('Type `help` now.')).toEqual(['said: Type `help` now.'])
  })
})

describe('messageParts, with an asterisk left open', () => {
  it('does not show it outside the bubbles', () => {
    expect(read('"Or maybe," *she murmurs, leaning in, her voice low. "It is just me."')).toEqual(['said: "Or maybe," she murmurs, leaning in, her voice low. "It is just me."'])
    expect(read('She laughs.* "Fine."\n\n***')).toEqual(['told: She laughs.', 'said: "Fine."', 'told: ***'])
  })
})

describe('messageParts, cut at the length limit', () => {
  it('keeps the speech it stopped in inside its bubble', () => {
    expect(read('*She hums.* "Besides, we have to go. That is a')).toEqual(['told: She hums.', 'said: "Besides, we have to go. That is a'])
    expect(read('He is 6\' tall, or 72" more or less')).toEqual(['said: He is 6\' tall, or 72" more or less'])
  })
})

describe('messageParts, with asterisks', () => {
  it('takes what is outside them as said', () => {
    expect(read('*She waves.* Hi there! *The door closes.*')).toEqual(['told: She waves.', 'said: Hi there!', 'told: The door closes.'])
    expect(read('*nods*\n\nI know.\n\nI was there.')).toEqual(['told: nods', 'said: I know. / I was there.'])
  })

  it('leaves a stressed word in its sentence', () => {
    expect(read('*sighs* I *really* mean it.')).toEqual(['told: sighs', 'said: I really mean it.'])
  })

  it('takes a long paragraph all between asterisks as told', () => {
    const long = 'The rain keeps on against the window, and nobody in the room says a word for a long while.'
    expect(read(`*${long}*\n\nWell.`)).toEqual([`told: ${long}`, 'said: Well.'])
  })
})

describe('messageParts, with nothing to tell apart', () => {
  it('is one bubble, paragraphs included', () => {
    expect(read('Lost, mostly.\n\nThe sign said harbour.')).toEqual(['said: Lost, mostly. / The sign said harbour.'])
  })

  it('gives nothing for an empty message', () => {
    expect(messageParts('  ')).toEqual([])
  })
})

describe('messageParts, while a reply is being written', () => {
  it('opens the bubble at the opening quote, without waiting for the closing one', () => {
    expect(read('She waves. "Hi th', { streaming: true })).toEqual(['told: She waves.', 'said: "Hi th'])
    expect(read('She waves. "Hi." Then she nods. “You', { streaming: true })).toEqual(['told: She waves.', 'said: "Hi."', 'told: Then she nods.', 'said: “You'])
    // Once it is over, a quote left open in the middle of a sentence is only a sign.
    expect(read('It is 6" long.')).toEqual(['said: It is 6" long.'])
  })

  it('takes a text without speech yet as told, unless the character never tells it apart', () => {
    expect(read('She looks up', { streaming: true })).toEqual(['told: She looks up'])
    expect(read('I am here', { streaming: true, plainTalker: true })).toEqual(['said: I am here'])
  })
})

describe('messageParts and pictures', () => {
  it('keeps a picture, outside the bubble', () => {
    const parts = messageParts('![](https://img.example/a.png)\n\n"Look."')
    expect(parts.map((part) => part.kind)).toEqual(['told', 'said'])
    expect(parts[0]!.html).toContain('class="media-picture"')
  })
})

describe('tellsApart and isMostlyTold', () => {
  it('knows a message with quotes or actions from a plain one', () => {
    expect(tellsApart('She waves. "Hi."')).toBe(true)
    expect(tellsApart('*waves* Hi')).toBe(true)
    expect(tellsApart('Hi, I am here.')).toBe(false)
  })

  it('finds the messages that are nearly all narration', () => {
    const page = 'The rain keeps on against the window. '.repeat(30)
    expect(isMostlyTold(messageParts(`${page}\n\n"Well."`))).toBe(true)
    expect(isMostlyTold(messageParts(`She waves. "Hi."`))).toBe(false)
    expect(isMostlyTold(messageParts(`${page}\n\n"${'I said no. '.repeat(20)}"`))).toBe(false)
  })
})
