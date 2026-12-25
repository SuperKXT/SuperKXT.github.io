# Personal Website

This is my personal website, build using [Astro](https://astro.build/).

There is not much to see here yet.

## Resume

[`src/pages/resume.astro`](src/pages/resume.astro) is the only copy of the resume. `pnpm build` prints it to `/resume.pdf`, and fails if it no longer fits one page. The phone number is only in the PDF: [`integrations/resume-pdf.ts`](integrations/resume-pdf.ts) adds it. The dev server prints a fresh `/resume.pdf` on every request.

Printing needs a browser: run `pnpm exec playwright install chromium` once.
