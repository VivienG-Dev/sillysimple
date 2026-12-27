import { describe, expect, it } from 'vitest'
import { closeOpenAction, formatMessage } from './format'

describe('formatMessage', () => {
  it('makes paragraphs and italics, and escapes the rest', () => {
    expect(formatMessage('*waves* Hi <b>you</b>\n\nBye')).toBe('<p><em>waves</em> Hi &lt;b&gt;you&lt;/b&gt;</p><p>Bye</p>')
  })

  it('shows a Markdown picture and an HTML sound, rebuilt from their address alone', () => {
    const html = formatMessage(
      'Before\n\n<audio controls src="https://files.example/song.mp3" style="filter: invert(1)" onplay="alert(1)">\n\n![](https://img.example/a.png)',
    )
    expect(html).toBe(
      '<p>Before</p>' +
        '<p><audio class="media-sound" controls preload="none" src="card://web/https%3A%2F%2Ffiles.example%2Fsong.mp3"></audio></p>' +
        '<p><img class="media-picture" src="card://web/https%3A%2F%2Fimg.example%2Fa.png" alt="" loading="lazy" referrerpolicy="no-referrer" /></p>',
    )
  })

  it('reads an <img> tag and its alt', () => {
    expect(formatMessage(`<img alt="Park" src='https://img.example/p.jpg'>`)).toContain('src="card://web/https%3A%2F%2Fimg.example%2Fp.jpg" alt="Park"')
  })

  it('never loads anything but https, and never lets a quote out of the address', () => {
    expect(formatMessage('![](http://img.example/a.png) ok')).toBe('<p>ok</p>')
    expect(formatMessage('<img src="javascript:alert(1)">ok')).toBe('<p>ok</p>')
    expect(formatMessage('<img src=https://a.example/x.png"onerror="alert(1)>')).not.toContain('onerror="')
  })

  it('leaves pictures and sounds out when they are turned off', () => {
    expect(formatMessage('Hi\n\n![](https://img.example/a.png)', { media: false })).toBe('<p>Hi</p>')
  })

  it('marks what is said between quotes, whichever quotes, and not when turned off', () => {
    expect(formatMessage('*smiles* "Hi." She waits.')).toBe('<p><em>smiles</em> <span class="say">&quot;Hi.&quot;</span> She waits.</p>')
    expect(formatMessage('“Oui ?” « Non. »')).toBe('<p><span class="say">“Oui ?”</span> <span class="say">« Non. »</span></p>')
    expect(formatMessage('"Hi."', { styled: false })).toBe('<p>&quot;Hi.&quot;</p>')
  })

  it('reads **bold** before *italics*, and leaves a quote that is still open alone', () => {
    expect(formatMessage('**Stop!** *runs*')).toBe('<p><strong>Stop!</strong> <em>runs</em></p>')
    expect(formatMessage('"Wait, I')).toBe('<p>&quot;Wait, I</p>')
  })

  it('shows a long paragraph written all between asterisks as plain telling, and keeps a short one an action', () => {
    const long = 'The word "dirty" hangs in the air, thick and heavy, while the rain keeps on against the window.'
    expect(formatMessage(`*${long}*\n\n*nods*`)).toBe(
      '<p>The word <span class="say">&quot;dirty&quot;</span> hangs in the air, thick and heavy, while the rain keeps on against the window.</p>' +
        '<p><em>nods</em></p>',
    )
    expect(formatMessage(`"Hi." *${long}*`)).toContain('<em>')
  })
})

describe('closeOpenAction', () => {
  it('closes the action being written, and leaves the rest alone', () => {
    expect(closeOpenAction('*She waves.* "Hi." *She adjusts her')).toBe('*She waves.* "Hi." *She adjusts her*')
    expect(closeOpenAction('*She waves.*\n\n*Then ')).toBe('*She waves.*\n\n*Then*')
    expect(closeOpenAction('"Hi." *')).toBe('"Hi." ')
    expect(closeOpenAction('*She waves.* "Hi."')).toBe('*She waves.* "Hi."')
    expect(closeOpenAction('**Stop!** she')).toBe('**Stop!** she')
  })
})

describe('formatMessage and HTML comments', () => {
  it('does not show a comment, nor the pictures inside it', () => {
    const html = formatMessage('She waves.\n\n<!-- For the model only:\n![a](https://example.com/a.png)\n-->', { media: true })
    expect(html).toBe('<p>She waves.</p>')
  })
})

describe('formatMessage and a line break inside a quote', () => {
  it('keeps what is said as one, across the line break', () => {
    expect(formatMessage('She stares. "Too\nwhat." Then silence.')).toBe(
      '<p>She stares. <span class="say">&quot;Too<br>what.&quot;</span> Then silence.</p>',
    )
  })

  it('does not run a quote over into the next paragraph', () => {
    expect(formatMessage('"Wait\n\nwhat." she says.')).toBe('<p>&quot;Wait</p><p>what.&quot; she says.</p>')
  })
})

describe('formatMessage and a name before what is said', () => {
  it('starts a paragraph at each "Name:" after the end of a sentence, with the name in bold', () => {
    expect(formatMessage('The door opens. Kara: "You came." Old Tom: *nods slowly*')).toBe(
      '<p>The door opens.</p>' +
        '<p><strong class="speaker">Kara:</strong> <span class="say">&quot;You came.&quot;</span></p>' +
        '<p><strong class="speaker">Old Tom:</strong> <em>nods slowly</em></p>',
    )
  })

  it('makes a line that starts with a name a paragraph of its own', () => {
    expect(formatMessage('Rain on the glass.\nKara: Not now.')).toBe('<p>Rain on the glass.</p><p><strong class="speaker">Kara:</strong> Not now.</p>')
  })

  it('does the same with a non-breaking space around the name', () => {
    expect(formatMessage('"Ask me."\u00a0Kara:\u00a0*Her lips tingle.*')).toBe(
      '<p><span class="say">&quot;Ask me.&quot;</span></p><p><strong class="speaker">Kara:</strong>\u00a0<em>Her lips tingle.</em></p>',
    )
  })

  it('leaves a colon inside a sentence alone', () => {
    expect(formatMessage('She knows one rule: never look back.')).toBe('<p>She knows one rule: never look back.</p>')
    expect(formatMessage('He says Note: this is fine.')).toBe('<p>He says Note: this is fine.</p>')
  })
})
