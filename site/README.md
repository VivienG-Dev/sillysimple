# The SillySimple website

A few pages that present the app, answer questions and show how to use it. Built with Nuxt
into plain files: nothing is worked out when a page is asked for, and there is no server
behind the site. How it should look is in `DESIGN.md`, at the root of the project.

| Page | Address | What it is |
|---|---|---|
| Home | `/` | what the app is, in eight parts, and the download |
| Help | `/help/` | what people ask, by subject, and the app's words in plain language |
| Guides | `/guides/` | the list of guides |
| A guide | `/guides/<name>/` | one thing shown in a film of the real app, with the icon saying what to do |

## Commands

```bash
pnpm install     # once
pnpm dev         # the site with hot reload, on http://localhost:3100
pnpm generate    # the site as plain files, in .output/public
pnpm preview     # look at what generate made
pnpm typecheck   # check types
```

The site is its own project: it has its own `package.json` and its own dependencies, and
the app's commands do not touch it. Requires Node 22.12 or newer.

To put it online, upload the content of `.output/public` to any host of static files.

## Where things are

```
app/
  app.vue              every page goes through its layout
  app.config.ts        the download addresses, the address of the site, and that of the code
  error.vue            the page for an address that leads nowhere (built as 404.html)
  layouts/
    default.vue        the home page: the bar, the page from edge to edge, the foot
    doc.vue            the pages that are read (help, guides): the same, in one column
  pages/
    index.vue          the home page: the order of its parts
    help.vue           the Help page
    guides/index.vue   the list of guides
    guides/[slug].vue  one guide
  components/          sorted by what they belong to; each keeps its own name
    site/              the bar at the top (with the menu of the phone) and the foot
    home/              the parts of the home page (HeroSection, StoriesSection…)
    brand/             the icon, the icon alive, its entrance, the icon as a guide
    film/              the player of a film of the app
    help/              a subject of the Help page
    guide/             a guide as it is watched, and its card in the list
  composables/
    usePage.ts         what a page says to browsers and search engines (title, description…)
    useFilmPlayback.ts a film that starts when it is in sight and knows which part it shows
    useSeen.ts         tells a part when it comes into sight, to play its movement once
  data/                what the pages show, apart from how they show it
    help.ts            the questions of the Help page
    guides.ts          the guides: their steps, and what the icon says at each
    stories.json       the stories of the home page (written by `pnpm stories`)
    films.json         how long each film lasts and when its parts start (written by the film scripts)
    notes.json         what the app noted during a real chat
  utils/               small functions over that data: which film goes where, which guides are ready…
  assets/css/          tokens.css (colours, type, spacing) and base.css
  assets/brand/        the icon's shapes and the wordmark, as in the app
public/
  film/                the films, and the picture each shows before it plays
  shots/               pictures of the app
  stories/             the pictures of the stories that have one
scripts/
  stories.mjs          makes data/stories.json from the app's stories
  sitemap.mjs          lists the pages for search engines, after each build
  film/                films the real app (see "The films")
```

## Adding to the site

- **A question**: add it to `app/data/help.ts`, under its subject. It is on the Help page
  and in what search engines read of it, with an address of its own (`/help/#its-id`).
- **A guide**: film it (see "The films"), then add it to `app/data/guides.ts` with one
  step for each part of its film. A guide whose film is not made yet is simply not shown.
- **A page**: a file in `app/pages/`. Give it `usePage({ title, description, path })`, and
  `definePageMeta({ layout: 'doc' })` if it is a page to read. Link to it from the bar or
  the foot (`app/utils/site.ts`): the build starts from the home page and follows the links,
  so a page nothing links to is not built.

## For search engines

- Every page has its own title and description (`usePage`), one main title, and its text is
  in the page as it is built: nothing waits for a script.
- The home page says what the app is, the Help page lists its questions and answers, and
  each guide its steps, in the form search engines read (schema.org).
- `pnpm generate` ends by writing `robots.txt`, and `sitemap.xml` once the site has an
  address (below).
- Addresses end with a slash (`/help/`).

## When the app is ready to download

Put the address of each installer in `app/app.config.ts`. Until a line is filled, the page
says that the app is not out yet, and shows no download button for that system.

## When the site has its address

Put it in `url`, in `app/app.config.ts` (`https://…`, without a slash at the end). Three
things need it and are left out until then: the picture shown when a link is shared
(`public/og.png`), the address search engines keep for each page, and `sitemap.xml`.

## When the code is public

Put its address in `repo`, in `app/app.config.ts` (`https://github.com/…`, without a slash
at the end). Until then the site says the app is free and, in Help, that it is under the
GPL-3.0 licence and that its code is not public yet. With the address: the top of the home
page says "Free and open source", GitHub's mark in the foot (there from the start, dimmed and
leading nowhere) becomes the link to the code, the Help answer links to it too, and a question appears on where to report a problem (the "Issues" of that address).

## The stories

The page shows the stories that come with the app, read from the app's own cards in
`../scenarios`. After adding or changing one there:

```bash
pnpm stories
```

A story shows its picture when `public/stories/<name>.webp` exists (about 640 pixels wide),
and its initials otherwise, as in the app.

## The films

Each film in `public/film/` is the real app, filmed. `app/data/films.json` says how long each
one lasts and when its parts start; a guide in `app/data/guides.ts` has one step for each part.

## What comes from the app

These files are copies of the app's, with the differences written at the top of each. When
the app's version changes, change these too.

| Here | In the app |
|---|---|
| `app/assets/brand/shapes.ts`, `wordmark.png` | `src/renderer/assets/brand/` (unchanged) |
| `app/components/brand/AppIcon.vue` | `src/renderer/components/AppIcon.vue` |
| `app/components/brand/AppMascot.vue` | `src/renderer/components/AppMascot.vue` |
| `app/components/brand/LogoIntro.vue` | `src/renderer/components/LogoIntro.vue` (an earlier version: without the talking icon inside) |
| `app/components/brand/MascotGuide.vue` | `src/renderer/components/MascotGuide.vue`, redrawn in the site's colours |
| the answers of `app/data/help.ts`, where the app says the same | `src/renderer/pages/settings/help.vue`, and the labels of the settings |
| `app/utils/avatar.ts` | `src/renderer/utils/avatar.ts` (unchanged) |
| `app/utils/format.ts` | two functions of `src/renderer/utils/format.ts` and `src/core/prompt/macros.ts` |
| the three models in `app/components/home/ComputerSection.vue` | `src/core/engine/models.ts` (names, sizes, memory each needs) |
