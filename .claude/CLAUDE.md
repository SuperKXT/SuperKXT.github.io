# superkxt.com

Saad Khan's personal site: Astro, static, no UI framework. Pushing `main` deploys it to GitHub Pages. The repo and everything in `public/` are public.

- **About Saad**: `personal/saad/saad-khan-history.md` in Saad's Google Drive holds Saad's work history with the evidence for it, how each resume claim was settled, and where to look for newer facts. Read it before changing the resume or any text about Saad, and add what you learn. Open it at `~/GoogleDrive/personal/saad/` where Drive is mounted, or find it by name with the Google Drive connector, which can read it but not edit it. If neither works, ask Saad. It names customers and colleagues: keep such details out of tracked files, commits and pull requests.

## Checks

- `pnpm build` type-checks, builds, and prints the resume. `pnpm test` runs Vitest in headless Chromium. Both need `pnpm exec playwright install chromium` once. Run both before handing work over.
- `public/` is copied as is and never type-checked or bundled: open what you change there in a browser.
- Look at a changed page in light and dark, at phone width (375px), and with reduced motion.

## Pages

- Every page in `src/pages/` uses `src/layouts/Layout.astro`, which owns the theme, the reset, the shared classes and the page transitions. Read its `<style is:global>` before styling anything.
- Take colors from its variables (`--ink`, `--surface`, `--primary`…). They follow the theme through `light-dark()`. Purple is the only brand color. The bright fills (`--yellow`, `--green`) mark states in the games and the menu; they stay the same in both themes and take `--on-fill` text.
- The look: `brutal` on `<main>`, 2px ink borders, hard offset shadows, `pressable` on anything you can press. The favicon is only a favicon; the logo is `src/components/Logo.astro`.
- Follow the **Aesthetic** below when building a new page or updating an existing one.
- Page transitions: a home page link named `title-<route>` turns into that page's `<h1>`, and elements with `piece` pop in by `--order`. A new page needs its link in `src/pages/index.astro` named this way (not `404`, which nothing links to).
- Everything works without JavaScript or view transitions where it can, and with a keyboard. Give each new effect a reduced-motion path.
- Game and parsing logic lives outside the page, free of the DOM (`src/canal-control/`, `src/binary-tree/`, `src/wordle/`).
- A share image belongs in `src/assets/share/`, imported, so its URL changes with its contents.
- Barlow loads in 400, 600, 700 and 800. Only the resume uses 600, so it is not preloaded.

## Aesthetic

Playful neo-brutalism: a tidy desk of stickers and board-game pieces on dotted paper. It should feel handmade, solid and fun to touch, and never like a template. The code holds the exact values: take them from the layout and the page most like yours. The resume is a quieter version, with its own rules below.

- **Bold and flat**: thick ink outlines, solid fills, rounded corners, and hard shadows as if cut from card. No gradients for decoration, soft shadows or glassy effects.
- **Depth means something**: what is raised can be pressed or holds a group together; what is flat is there to be read or filled in.
- **Color is sparing**: ink on paper does most of the work, and purple marks what matters most. Bright colors carry meaning, never decoration, and never alone: a mark, a word or a line says the same thing. A page may add a color its subject calls for, as water does in Canal Control.
- **Both themes are designed**: dark is the same desk at night, with purple shadows, not an inverted copy.
- **Type is chunky and friendly**: heavy headings, buttons and numbers against plain body text. A page's title is big, often with part of it in a colored tag.
- **Controls feel physical**: they lift to meet you and sink when pressed. Focus is as lively as hover, and feedback appears on the thing you touched.
- **Motion is quick and springy**: things pop, drop and wiggle in answer to an action or a change, then settle. Longer flourishes are for rare moments, like the logo building itself or a finished level.
- **Pages are roomy and focused**: one clear purpose, one main action, generous gaps, and the tool or game itself up front rather than an introduction to it.
- **Drawings match the interface**: simple shapes with ink outlines and flat fills. The logo's diamonds and diagonals are the motif to reach for.
- **Words are plain and warm**: short sentences that say what to do or what happened, with a little play where it fits ("Build the canal. Beat the water."). No marketing talk.

## Resume

- `src/pages/resume.astro` is the only copy of the text. `integrations/resume-pdf.ts` prints it to `/resume.pdf` and adds the phone number, which stays off the web page.
- It must fit one A4 page, or the build fails. Shorten the text before shrinking the type.
- The page and the PDF must look the same. Sizes are in em and a wide screen's sheet is as many em across as the paper, so lines break alike: change shared rules, not only the print ones.
- Design it for a mono printer first: black ink carries the structure, purple only adds to it, and nothing is told by color alone. Saad finds large color bands and boxes that split a job from its company too much.
- `moves` are from → to chips inside the role where the change happened. List only those no bullet already tells.
- One phrase per role may be bold (`key`): its achievement, not a tool or a version.
- Applicant trackers read the PDF's text, some in the order it was painted: `pdftotext -raw` must start with the name and keep each section and skill in place. The `z-index: 0` print rules see to that.
- After a change, compare a wide screenshot with the PDF, in color and gray (`pdftoppm -r 110 [-gray] -png dist/resume.pdf <out>`). A word alone on a line, or a wrapped contacts row, means rewording.
- The experience is drawn as a Git graph: one line past every company, with its roles branching off.
- `uses` lists the skills a point shows; the page marks those points in yellow when a skill is pressed. Update it with the text. Every listed skill must have a point, or the build fails: tag only work the history file or a repo backs, on a point whose words make it believable.

## Where things are

What the names don't tell you; the rest is in the files.

- Pages: `index` (home), `wordle` (narrows down Wordle answers, also from a screenshot), `canal-control` (a pipe-laying puzzle game), `binary-tree`, `menu` (a two-week home meal plan, in Urdu), `resume`, `404` (three digit tiles that roll when pressed; GitHub Pages serves it at any missing address, so its links must start with `/`).
- `src/wordle/screenshot-fixtures/`: real screenshots that `screenshot.test.ts` reads, the only tests here.
- `.github/workflows/deploy.yml`: builds and deploys `main`. It installs Chromium first, to print the resume.
- `public/rclone-privacy.txt`: served for Saad's rclone setup, not linked from the site.

## Archived pages

`public/v1`, `public/v2` and `public/the-teacher` are kept as they were: fix breakage only. `public/school-nexus` is a saved copy of SchoolNexus's interface with its data set at Hogwarts. It has no server: `js/demo.js` answers every `$.get`/`$.post` in the browser, starting from `js/demo-data.js`, keeps changes in `sessionStorage`, and treats 14 February 2018 as today. `js/demo-sheets.js` reads and writes the Excel files, and `js/main.js` is the product's own script, minified. Any new data there must be made up, with phone numbers from the range reserved for fiction (`+44 1632 960xxx`).

## Conventions

- Dependencies are pinned to exact versions.
- Commit titles are short imperative sentences about the effect ("Give the home page a Largest Contentful Paint"); the body says why. Work goes through a pull request.
- Comments explain why, in plain words.

## Keeping these notes true

- A change that makes a line here wrong includes the fix to that line. Check before handing work over.
- Add a line when Saad corrects you on something that will come up again, or when something cost you time that the code doesn't explain. Leave out what a file or command already shows.
- Facts and decisions about Saad go in the private history file, with their source and date. Correct the old entry instead of adding a second one. If you can't edit the file, give Saad the exact text to add.

# Scratch files

- Put every temporary file (test scripts, renders, screenshots, browser profiles, intermediate output) in `.scratch/` at the repo root, in a subfolder named for the task. Use it instead of `/tmp` or any session scratchpad directory. It is gitignored.
- When the session's work is done, delete the subfolders you created, and `.scratch/` itself if that leaves it empty. Work isn't done while the user still has a pending decision or follow-up that needs the files.
- Leave files you didn't create; another session may be using them.
- Before deleting, move anything the user wants to keep to a permanent place.
