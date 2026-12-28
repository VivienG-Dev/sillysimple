import { describe, expect, it } from 'vitest'
import { PICTURE_TEXT_MAX, animaPicturePrompt, comfyPicturePrompt, openRouterPicturePrompt, picturePrompt, pictureRequest, readPictureAction, readPictureDescription, readPictureText } from './scenePicture'

describe('what is to be drawn', () => {
  it('prepares natural prose for general image models without asking for manga tags', () => {
    const [system, user] = pictureRequest({ name: 'Mina', description: 'Red hair.', withCard: true, prose: true, lines: [{ name: 'Mina', content: '*She sits by the window.*' }] })
    expect(system!.content).toContain('concise natural English')
    expect(system!.content).not.toContain('WHO: 1girl')
    expect(user!.content).not.toContain('Red hair.')
    expect(readPictureDescription('WHO: Red hair.\nCLOTHES: A blue coat, without a scarf.\nSCENE: She sits beside the window, looking outside.', true))
      .toBe('A blue coat, without a scarf. She sits beside the window, looking outside.')
    expect(readPictureDescription('CLOTHES: unknown\nSCENE: She sits.', true)).toBe('She sits.')
    expect(readPictureDescription('CLOTHES: A blue coat.', true)).toBe('')
    expect(readPictureDescription('WHO: Red hair.\nSCENE: She sits.', false)).toBe('Red hair. She sits.')
  })

  it('requests a photographic rendering without copying an illustrated avatar style', () => {
    const prompt = openRouterPicturePrompt('A blue coat by a window.', true, 'realistic')
    expect(prompt).toContain('realistic photograph')
    expect(prompt).toContain('identity reference')
    expect(prompt).toContain('Follow the described current clothes')
    expect(prompt).not.toContain('Follow the art style of the avatar')
    expect(prompt).not.toMatch(/masterpiece|very aesthetic|1girl/)
    expect(openRouterPicturePrompt('A blue coat.', true, 'avatar')).toContain('Follow the art style of the avatar')
    expect(openRouterPicturePrompt('A blue coat.', false, 'anime')).not.toContain('attached avatar')
  })
  describe('for the user\'s own ComfyUI', () => {
    const lines = [{ name: 'Mina', content: '*She sits by the window.*' }]
    const written = 'POSE: She sits on a wooden chair.\nHEAD:\nUpright and level, turned to the window.\nCLOTHES: unknown\nPLACE: A small kitchen.\n**LIGHT:** Soft morning light.\nCAMERA: Upper body, eye level.\n\nI hope this helps!'

    it('asks for a detailed description that always says how the head is held', () => {
      const [system, user] = pictureRequest({ name: 'Mina', description: 'Red hair.', withCard: true, prose: true, detailed: true, lines })
      for (const label of ['POSE', 'HEAD', 'CLOTHES', 'PLACE', 'LIGHT', 'CAMERA']) expect(system!.content).toMatch(new RegExp(`^${label}: `, 'm'))
      expect(system!.content).toContain('exactly six lines')
      expect(system!.content).not.toMatch(/\{\{|^WHO:/m)
      expect(user!.content).not.toContain('Red hair.')
      const [alone] = pictureRequest({ name: 'Mina', description: 'Red hair.', withCard: false, detailed: true, lines })
      expect(alone!.content).toContain('exactly seven lines')
      expect(alone!.content).toMatch(/^WHO: a short description/m)
    })

    it('reads it, and says which clothes when the story does not', () => {
      expect(readPictureDescription(written, true)).toBe('She sits on a wooden chair. Head: Upright and level, turned to the window. The same clothes as in the avatar. A small kitchen. Soft morning light. Upper body, eye level.')
      expect(readPictureDescription(written, false)).not.toContain('avatar')
      expect(readPictureDescription(`POSE: ${'She sits. '.repeat(150)}`, true)).toBe('')
      expect(readPictureDescription(`POSE: ${'She sits. '.repeat(150)}`, true, 2400)).not.toBe('')
    })

    it('keeps who they are from the avatar, not how they hold their head', () => {
      const prompt = comfyPicturePrompt('She stands in the rain. The same clothes as in the avatar.', true, 'realistic')
      expect(prompt).toContain('exactly the same face')
      expect(prompt).toContain('The head is upright and level')
      expect(prompt).toContain('The same clothes as in <image1>.')
      expect(prompt).toContain('realistic photograph')
      const tilted = readPictureDescription('POSE: She sits.\nHEAD: Tilted to the left.', true)
      expect(comfyPicturePrompt(tilted, true, 'avatar')).not.toContain('upright and level')
      expect(comfyPicturePrompt('Her head rests on her hand.', true, 'avatar')).not.toContain('upright and level')
      expect(comfyPicturePrompt('She stands.', false, 'realistic')).not.toContain('<image1>')
    })
  })

  describe('for Anima', () => {
    const written = "WHO: 1girl, Mina, red_hair\n**ACTION:** Mina grabs the viewer's wrist with her right hand and pulls. Her eyes are wide\nSCENE: grabbing, leaning forward, pov, kitchen\nCLOTHES: unknown\n\nThere you go!"

    it('asks for what happens in the message first, in sentences', () => {
      const [system, user] = pictureRequest({ name: 'Mina', description: 'Red hair.', action: true, lines: [{ name: 'Mina', content: '*She grabs his wrist.*' }] })
      expect(system!.content).toContain('what Mina is DOING')
      for (const label of ['WHO', 'ACTION', 'SCENE', 'CLOTHES']) expect(system!.content).toMatch(new RegExp(`^${label}: `, 'm'))
      expect(system!.content).not.toContain('{{')
      expect(user!.content).toContain('Red hair.')
      expect(user!.content).toContain('Write the four lines.')
      expect(system!.content).toContain('ACTION is literal')
    })

    it('reads who it is, the action, then the scene, without the name', () => {
      const text = readPictureAction(written, 'Mina')
      expect(text).toBe("1girl, red hair\nthe character grabs the viewer's wrist with her right hand and pulls. Her eyes are wide.\ngrabbing, leaning forward, pov, kitchen")
      expect(animaPicturePrompt(`${text}, `)).toMatch(/score_7, 1girl, red hair\. the character grabs .* Her eyes are wide\. grabbing, leaning forward, pov, kitchen$/)
      expect(animaPicturePrompt('1girl, sitting, ')).toMatch(/solo, 1girl, sitting$/)
    })

    it('needs the action, and never cuts it', () => {
      expect(readPictureAction('WHO: 1girl\nSCENE: sitting', 'Mina')).toBe('')
      expect(readPictureAction('ACTION:\nShe jumps over the fence.', 'Mina')).toBe('She jumps over the fence.')
      expect(readPictureAction('ACTION: She ties a cloth around your arm, looking at you.', 'Mina')).toBe("She ties a cloth around the viewer's arm, looking at the viewer.")
      const long = readPictureAction(`ACTION: She jumps.\nSCENE: ${Array.from({ length: 28 }, (_, index) => `detail ${index} ${'x'.repeat(60)}`).join(', ')}`, 'Mina')
      expect(long.length).toBeLessThanOrEqual(PICTURE_TEXT_MAX)
      expect(long).toContain('She jumps.')
    })
  })

  it('never has a minor drawn in a sexual way, whatever draws', () => {
    for (const kind of [{}, { prose: true }, { prose: true, detailed: true }, { action: true }, { withCard: true }]) {
      expect(pictureRequest({ name: 'Mina', description: '', lines: [], ...kind })[0]!.content).toContain('if Mina is under 18')
    }
  })

  it('gives the model the character, what is known of the scene, and the last messages', () => {
    const [system, user] = pictureRequest({
      name: 'Mina',
      description: 'Red hair, tired eyes.',
      outfit: 'a blue apron',
      place: 'the bakery',
      lines: [{ name: 'Ren', content: 'Hello?' }, { name: 'Mina', content: '*She looks up.*' }],
    })
    expect(system!.content).toContain('one character alone in the picture: Mina')
    expect(user!.content).toContain('Red hair, tired eyes.')
    expect(user!.content).toContain('Mina was last noted wearing: a blue apron')
    expect(user!.content).toContain('Last noted place: the bakery')
    expect(user!.content).toContain('Earlier messages (context only):\nRen: Hello?')
    expect(user!.content).toContain('MESSAGE TO ILLUSTRATE:\nMina: *She looks up.*')
  })

  it('reads the three lines as one, without what gets in the way', () => {
    const written = 'Sure!\nWHO: 1girl, Mina, red_hair, tired eyes\n**CLOTHES:** blue apron, none\n- SCENE: upper body, "smile", bakery, red hair.\nHope it helps'
    expect(readPictureText(written, 'Mina')).toBe('1girl, red hair, tired eyes, blue apron, upper body, smile, bakery')
  })

  it('lets the avatar supply appearance while keeping the current outfit and scene', () => {
    const [system, user] = pictureRequest({
      name: 'Mina',
      description: 'Red hair, green eyes, a white dress, watercolor style.',
      withCard: true,
      outfit: 'a blue coat',
      place: 'the forest',
      lines: [{ name: 'Mina', content: '*She puts on the coat and walks into the snow.*' }],
    })
    expect(system!.content).toContain('Write exactly two lines')
    expect(system!.content).toContain('you cannot see that image')
    expect(system!.content).toContain('do not describe or guess these in any line')
    expect(system!.content).not.toContain('WHO:')
    expect(user!.content).not.toMatch(/Red hair|green eyes|white dress|watercolor/)
    expect(user!.content).toContain('Mina was last noted wearing: a blue coat')
    expect(user!.content).toContain('Last noted place: the forest')
    expect(user!.content).toContain('walks into the snow')
  })

  it('uses the written appearance when there is no avatar', () => {
    const [system, user] = pictureRequest({ name: 'Rowan', description: 'Grey hair, amber eyes.', withCard: false, lines: [] })
    expect(system!.content).toContain('Write exactly three lines')
    expect(system!.content).toContain('WHO:')
    expect(user!.content).toContain('Grey hair, amber eyes.')
  })

  it('separates the selected ending from earlier messages and possibly stale notes', () => {
    const [system, user] = pictureRequest({
      name: 'Mina', description: '', withCard: true, outfit: 'red coat', place: 'the kitchen',
      lines: [
        { name: 'Ren', content: 'Old irrelevant scene.' },
        { name: 'Mina', content: '*She stands in the kitchen.*' },
        { name: 'Ren', content: 'We could go to the beach tomorrow.' },
        { name: 'Mina', content: '*She picks up her bag.*' },
        { name: 'Mina', content: '*She leaves her coat behind and sits on the garden bench.*' },
      ],
    })
    expect(user!.content).not.toContain('Old irrelevant scene.')
    const [context, target] = user!.content.split('MESSAGE TO ILLUSTRATE:')
    expect(context).toContain('Last noted details (may lag behind the story)')
    expect(context).toContain('the beach tomorrow')
    expect(target).toContain('leaves her coat behind and sits on the garden bench')
    expect(target).not.toContain('the beach tomorrow')
    expect(system!.content).toContain('any explicit change in the story takes priority')
    expect(system!.content).toContain('a spoken suggestion is not an action')
  })

  it('keeps the start and ending of a long selected message within a bounded request', () => {
    const [, user] = pictureRequest({
      name: 'Mina', description: '', withCard: true,
      lines: [{ name: 'Mina', content: `She changes into a blue coat. ${'A long conversation. '.repeat(400)} She sits beside the window.` }],
    })
    expect(user!.content).toContain('She changes into a blue coat.')
    expect(user!.content).toContain('[... middle omitted ...]')
    expect(user!.content).toContain('She sits beside the window.')
    expect(user!.content.length).toBeLessThan(3300)
  })

  it('ignores a model-written appearance when the avatar supplies it', () => {
    const written = 'WHO: 1girl, red hair, green eyes\nCLOTHES: blue coat\nSCENE: upper body, smile, snow, forest'
    expect(readPictureText(written, 'Mina', true)).toBe('blue coat, upper body, smile, snow, forest')
    expect(readPictureText('**CLOTHING:** blue coat\n- SCENE: smile, snow', 'Mina', true)).toBe('blue coat, smile, snow')
    expect(readPictureText('CLOTHES: none\nSCENE: upper body, smile', 'Mina', true)).toBe('upper body, smile')
    expect(readPictureText('WHO: 1girl, red hair, green eyes', 'Mina', true)).toBe('')
    expect(readPictureText('1girl, red hair, green eyes', 'Mina', true)).toBe('')
  })

  it('reads keywords without labels, and nothing out of a story', () => {
    expect(readPictureText('1boy, grey coat, rain, night', 'Rowan')).toBe('1boy, grey coat, rain, night')
    expect(readPictureText('He walks into the rain.', 'Rowan')).toBe('')
  })

  it('requires a usable scene rather than accepting clothes alone', () => {
    expect(readPictureText('CLOTHES: blue coat', 'Mina', true)).toBe('')
    expect(readPictureText('CLOTHES: blue coat\nSCENE: unknown', 'Mina', true)).toBe('')
    expect(readPictureText('WHO: 1girl\nCLOTHES: blue coat\nSCENE:', 'Mina')).toBe('')
    expect(readPictureText('__CLOTHES__: blue coat\n__SCENE__: upper body, sitting', 'Mina', true)).toBe('blue coat, upper body, sitting')
  })

  it('fits the editor limit without cutting a keyword in half', () => {
    const tags = Array.from({ length: 30 }, (_, index) => `detail ${index} ${'x'.repeat(60)}`)
    const text = readPictureText(`SCENE: ${tags.join(', ')}`, 'Mina', true)
    expect(text.length).toBeLessThanOrEqual(PICTURE_TEXT_MAX)
    expect(text.split(', ').length).toBeGreaterThan(1)
    expect(text.split(', ').every((tag) => tags.includes(tag))).toBe(true)
  })

  it('keeps the essential scene even when clothing details fill the budget', () => {
    const clothes = Array.from({ length: 50 }, (_, index) => `detail ${index} ${'x'.repeat(60)}`)
    const text = readPictureText(`CLOTHES: ${clothes.join(', ')}\nSCENE: upper body, sitting, smile, garden`, 'Mina', true)
    expect(text.length).toBeLessThanOrEqual(PICTURE_TEXT_MAX)
    expect(text.split(', ').length).toBeLessThanOrEqual(45)
    expect(text.split(', ')).toEqual(expect.arrayContaining(['upper body', 'sitting', 'smile']))
  })

  it('preserves clothing keywords without imposing a content rating', () => {
    expect(readPictureText('WHO: 1girl, red hair\nCLOTHES: lingerie, see-through robe\nSCENE: standing', 'Mina')).toBe('1girl, red hair, lingerie, see-through robe, standing')
    expect(picturePrompt('1girl, beach, ')).toBe('1girl, beach, solo, very aesthetic, masterpiece, no text')
  })
})
