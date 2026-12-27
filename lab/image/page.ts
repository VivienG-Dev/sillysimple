// The page that shows what was drawn, next to the card.

export interface Drawn {
  scene: string
  way: string
  file: string
  seconds: number
  prompt: string
}

const WAYS: Record<string, string> = { words: 'Words only', picture: "The card's picture", both: 'Both' }
const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

export function writePage(trial: { card: string; model: string; ways: string[]; scenes: { id: string; what: string }[]; drawn: Drawn[]; spent?: number }): string {
  const cell = (scene: string, way: string): string => {
    const one = trial.drawn.find((item) => item.scene === scene && item.way === way)
    return one
      ? `<td><a href="${one.file}"><img src="${one.file}" alt=""></a><small title="${escape(one.prompt)}">${one.seconds.toFixed(1)} s</small></td>`
      : '<td><small>Not drawn</small></td>'
  }
  return `<!DOCTYPE html>
<html lang="en"><meta charset="utf-8"><title>NovelAI trial: ${escape(trial.card)}</title>
<style>
  body { margin: 24px; background: #1b1a22; color: #eceaf4; font: 15px/1.5 system-ui, sans-serif }
  main { display: flex; gap: 24px; align-items: flex-start }
  .card { position: sticky; top: 24px; width: 240px; flex-shrink: 0 }
  img { width: 100%; border-radius: 10px; display: block }
  table { border-spacing: 12px 0; flex: 1; table-layout: fixed }
  th { text-align: left; padding: 14px 0 6px } td { vertical-align: top } small { color: #aaa6bb }
</style>
<h1>${escape(trial.card)}</h1>
<p>${escape(trial.model)}${trial.spent === undefined ? '' : `. Anlas spent: ${trial.spent}`}. Hover a time to read what was asked.</p>
<main><div class="card"><img src="card.png" alt="The card"><small>The card, as it was sent</small></div>
<table><tr>${trial.ways.map((way) => `<th>${WAYS[way] ?? way}</th>`).join('')}</tr>
${trial.scenes.map((scene) => `<tr><th colspan="${trial.ways.length}">${escape(scene.what)}</th></tr>\n<tr>${trial.ways.map((way) => cell(scene.id, way)).join('')}</tr>`).join('\n')}
</table></main></html>
`
}
