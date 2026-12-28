# Changelog

What changes from one version of SillySimple to the next. The installers are on
[sillysimple.app](https://sillysimple.app); an installed app finds new versions by itself
(Settings › Data & Privacy › Check for new versions).

## 0.1.9

### New

- **Pictures of the chat (beta).** *Draw*, under a reply, makes a picture of that moment with the
  character as on their card. The model says what there is to see, you change what you like, and
  what it costs is shown before anything is drawn. The pictures stay in the chat and are part of
  backups. Choose NovelAI, OpenRouter or NanoGPT with your own account, or your own ComfyUI. OpenRouter and NanoGPT offer models that accept an avatar,
  with realistic, anime or avatar-matched rendering, live price previews and reported costs saved with each image. Off until you
  turn it on: *Settings › Pictures*. The avatar guides appearance and art style; the chat supplies
  the current outfit, pose and scene. Cards without an avatar use their written description.
- **Your own ComfyUI.** With a good graphics card, pictures of the chat are free: *Settings ›
  Pictures › ComfyUI*, with its address, on this computer or another one at home. The app draws
  from the character's avatar, and says which files are missing. The rendering chooses the model:
  - *Realistic* and *Like the avatar*: Qwen-Image-2.1 Turbo, with a longer description: pose, head,
    clothes, place, light and camera.
  - *Anime*: Anima Turbo, from keywords, with sentences for what the character does in the
    message. It needs one more node in ComfyUI, *Anima Ref Adapter*, and uses the LoRA
    *anima-highres-aesthetic-boost* when it is there.
- **NanoGPT.** One more online service, for the replies (*Settings › Connection › Online service*)
  and for pictures (*Settings › Pictures*), with your own key. Its models come in two lists,
  *Standard* and *Uncensored*, as NanoGPT sorts them itself.
- **Models that draw.** OpenRouter and NanoGPT give their own lists, so their new models show up
  by themselves. Some to start with:
  - *NovelAI*: V4.5 Curated, the steadier one, and V4.5 Full, which knows more styles. Anime and
    illustration.
  - *OpenRouter*: Seedream 4.5, a starting point for realistic scenes.
  - *NanoGPT*: Vidu Q2 Reference, already selected, for realistic pictures as well as anime. It needs
    a card with an avatar.

  Each service has its own content rules, and some models are not offered in every country: the
  app then shows what the service answers.

## 0.1.8

### New

- **Speech bubbles.** What a character says now shows in a bubble with their picture beside it,
  as in a manga, and what they do is told around it, so a long reply reads as a dialogue
  instead of one block. You are on the right. It works with quotes ("Hi.") and with asterisks
  (*waves* Hi.); a message with neither is one bubble.
  Thoughts between backquotes (`I hope she stays.`) are told in a colour of their own. The picture follows a long reply down
  the screen. To go back to messages as plain text: *Settings › Appearance › Chat layout › Page*.
- **Something's off.** A button under the last reply says what is wrong with it in one click:
  it speaks for you, it repeats itself, it's out of character, nothing happens, too short,
  too long. The reply is written again without that, the first version stays one arrow away,
  and the rest of the chat keeps to it. What the chat keeps to is shown under the reply,
  and goes away with its ×.
- **Stories.** Several of your characters in one story. *New story*, in the library, asks who
  is in it, how it begins (the model can write it) and what they all know, in this story
  only: their cards are not changed. Then *Play*, as often as you like, or *Share*: one file
  that someone else drops in their library, leaving out whom they like. *Save as a story*, in
  a chat with several characters, makes one of how that chat began. Each character is still
  played alone too.
- **Notes written for you.** *Write one for me*, in a lorebook, a shared world or the notes of
  a story: the model writes one that fits the characters and the notes there are. Type a
  title or keywords first and it writes about that. *Undo* puts back what was there.
- **Shared worlds.** Characters who live in the same place can share what they know of it.
  In the *Lorebook* of a character, *Shared world* creates one: give it a name, choose who
  is in it, write its places and events once. Change a note, and it changes for everyone.
  A note a character already has moves there with *Share with other characters*. Each
  character is still played on their own, and an exported card takes its world's notes along.
- **Choose how many openings.** *Describe your character* has an *Openings* row: *Auto* (two,
  or as many as the idea asks) or 1 to 5, the first message included. No need to write
  "with three greetings" in the idea any more.
- **New characters in the format of a card you like.** *In the format of another card…*, in
  *Describe your character*, picks a card whose layout the new one follows: a bracketed
  list, W++, plain prose, its labels and its lengths. Nothing of what that card says is
  taken; its character's name is not even shown to the model. Without one, cards are
  written in the app's own format, as before.
- **Change a character in a few words.** In the editor of a character you have, *Change it*
  takes what should be different (another gender, another era, shyer, a new name) and the
  model rewrites only the parts of the card that this touches: description, greetings,
  lorebook notes and the rest, keeping everything else word for word. The parts change in
  the editor as they are written; nothing is saved until you save, and *Undo* puts the
  card back as it was.
- **Save as new character.** The editor of a character you have can now save what is in it
  as another character, picture and lorebook included, and leave the original as it was:
  a changed version next to the first one, by hand or with *Change it*. Under the same name
  it becomes "Mara 2", and its card in the library says *Version*.
- **Characters from the same story.** A new character can now be written from one you
  already have: their mother, their rival, the friend they keep mentioning. *New character
  from …'s story*, in the right panel (or the person-plus button on a card in the library),
  opens *Describe your character* with that story attached; *From another character's
  story…* picks one there. The model reads
  that character's card first and keeps its facts: names, places, the past, and who you are
  in it. The new card says who they are to each other and gets a lorebook note about them.

### Better

- **Whoever you speak to answers first.** In a chat with several characters, the first one of
  the list always spoke first. Now it is the one your message names; name nobody, and it is
  the one who spoke last.
- **Searches empty in a click.** Every search field has a cross once something is typed;
  Escape does the same.
- **A new look.** Rounder and calmer: the character list and the character's panel float
  beside the chat, buttons are pills, fewer lines. New letters too: Gloock for names and
  titles, Newsreader for the story, Onest for the rest. They ship with the app.
- **The library in colour.** Each character's card takes the colour of their picture (or of
  their initials). *Take the colours from the character* in Appearance turns it off.
- **A roomier character editor.** Writing or changing a character opens a page beside the
  character list instead of a small window. *Create character* and *Save* stay at the top;
  the name, picture, tagline and tags come first; each long text (description, personality,
  a greeting…) gets one big box of its own, picked from a short list, so a long text reads
  like a page. *Describe your character* and the advice sit in a column on the right.
- **One bar to write and to steer.** The message box is a single bar: *Direct the scene*,
  on its left, opens *More…*, *Something happens*, *Somewhere else* and *Later…*, each with a
  line saying what it does. The row of buttons above the box is gone.
- **The picture behind the chat fills the window**, behind the character list and the
  character's panel and up under the title bar, instead of stopping at the chat's edges.
- **One more greeting, whenever you like.** In the editor's *Greetings* tab, *Write one for
  me* has the model write another way to begin, different from the ones the character
  already has. As many times as you like, for a new character as for one you have; *Undo*
  takes the last one back. (The advice on a card only ever offered a second one.)
- **Tags from the card.** *Suggest*, beside the tags in the editor, has the model write tags
  from the rest of the card (the kind of story, the setting, the mood), keeping those that
  fit. *Undo* puts back the tags there were.
- **Saving is seen.** *Save* and *Create character* turn into a green *Saved* with a tick,
  the editor fades out, and a short message says the character is saved (or ready).
- **Earlier chats in a proper menu.** The chat's header lists your chats with the character
  in a menu of the app's own (date, number of messages), instead of the system's list.

- **A tidier scene at the top of the chat.** The card's scenario was shown as written, in a
  small pill: raw JSON, brackets and quotes included for some cards. It is now shown as a
  short note headed *The scene*, in plain sentences, with *Show all* for a long one. The
  model still reads the scenario as the card writes it.
- **Detailed ideas make detailed characters.** *Describe your character* used to write the
  same short card whatever the idea, so the start of a story written there lost most of its
  details. Every detail of the idea now goes into the card, and an idea of some sixty words
  or more (or one that asks for detail) gets a fuller card: a longer description and past,
  more traits and lorebook notes, longer openings.
- **A better way to add a character to a chat.** *Add a character* used to open a bare list
  of names. It now opens a panel with each character's picture and the start of who they
  are, a search field when the list is long, and the places left in the chat. Arrow keys
  and Enter work too.
- **Longer memory with large models.** The summary of a long chat used to stay under 700
  tokens whatever the model. It now grows with what the model can read: up to 2000 tokens
  with a 32k model, so a long story is summed up less tightly.
- **OpenAI models get their full context.** OpenAI does not say how much its models read,
  so the app fell back to 8k. It now knows the families (GPT-5, GPT-4.1, GPT-4o, o-series)
  and uses up to 32k with them, as with the other services.
- **Room for a detailed character idea.** *Describe your character* took 2,000 characters
  at most; it now takes 8,000, with a count that shows up near the limit. The box grows as
  you write and can be pulled taller by its corner, then folds back to two lines when you
  move on to the card, so the editor below keeps its room. Shift + Enter goes to a new line.
- **Taller boxes in the character editor.** Description, personality, greetings and the
  other long fields can now be pulled taller by their corner.

### Fixed

- **No more stray asterisk while a reply is written.** An action showed its opening `*` until
  the closing one came. It is in italics from its first word.
- **A reply cut at its length limit keeps its last line in its bubble**, and an asterisk the
  model forgot to close no longer shows outside a bubble.
- **First messages written for you no longer start with the character's name.** "Silas: …" came
  before what Silas does, as in the example dialogue.
- **"Kara: …" starts a new paragraph.** When a reply gives each speaker's lines after their
  name, it all ran together in one block. Each name now starts its own paragraph, in bold.
- **A stressed word in a line of dialogue looks stressed.** In `"I'm *growing up* fast"`, the
  word between asterisks took the dim colour of actions and seemed to drop out of the line.
  Inside quotes it now keeps the colour of speech, in italics.
- **A line break inside quotes no longer splits what is said.** In `"Too` / `what."`, the
  second line lost the colour of speech, and the voice read it as narration. Quotes now
  hold across a line break (not across a blank line, which starts a new paragraph).
- **Hidden notes in cards stay hidden.** Some cards hold notes for the model between
  `<!--` and `-->`. They showed in the chat, pictures inside them included. As in
  SillyTavern, they are now only for the model: not shown, not read aloud, not taken for
  the character's mood.
- **No more Ollama processes left behind.** The app's own Ollama could leave processes
  running after the app was closed, each holding a model in memory, and they piled up.
  It is now ended as a whole, and anything left by an earlier run is ended when it starts.

## 0.1.7

### New

- **The small model with online replies too.** With replies from another server or an
  online service, the app's small model (moods by meaning, lorebook notes by meaning, old
  moments of long chats) used to stay off. Settings › Connection can now run it on your
  computer anyway. Off by default, since it takes a download (the size is shown first);
  nothing more leaves your computer for it.

### Fixed

- **Choosing a model from a long list no longer blanks the window.** With OpenRouter,
  picking a model far down its list made the whole app slide out of the window, leaving
  an empty screen.

## 0.1.6

### New

- **Rewrite a reply.** A character's last reply can be written again the way you want it:
  *Shorter*, *Longer*, *More feeling*, *More dialogue*, or in your own words. The moment
  stays the same, only the telling changes.
- **Light that follows the mood.** Soft patches of colour drift behind the chat and take
  the mood of the character's last reply: warm when they smile, blue when they are sad,
  red when they are angry. On by default; Settings › Appearance turns it off.
- **Set dialogue apart.** What a character says between quotes takes a touch of their
  colour, so it stands out from the narration. In a chat with several characters, each
  one speaks in their own colour. Settings › Appearance.
- **Waiting lines.** While a character thinks, a short line in their mood says so,
  instead of three dots.

### Better

- **A real title bar.** One thin bar across the top of the window, on every screen, as in
  Discord or VS Code. On Windows the three window buttons now sit in it, in the app's
  colours, instead of floating over the character's picture. On a Mac the traffic lights
  sit in the same bar.
- **Easier to read.** Long narrative paragraphs and short actions are told apart, so a
  reply reads as a page of a story rather than one block of text.
