/// <reference types="node" />
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { chromium, type Page } from "playwright";

const PAGE = "/resume/";
const PDF = "/resume.pdf";
/** Only the PDF gives the phone number, which keeps it out of the web page. */
const PHONE = { label: "+92 336 5859516", href: "tel:+923365859516" };

/**
 * Chromium rounds lines and boxes to whole pixels, which at the size of print
 * shows: thin strokes, and diamonds off their line. So the page is laid out
 * this many times larger, and scaled back down.
 */
const ZOOM = 4;

/** Prints the resume page, laid out by its own print styles. */
export const print = async (origin: string, prepare?: (page: Page) => Promise<unknown>) => {
  const browser = await chromium.launch();
  try {
    // Without scripts, everything that is a button on screen is plain text.
    const page = await browser.newPage({ colorScheme: "light", javaScriptEnabled: false });
    await prepare?.(page);
    await page.goto(new URL(PAGE, origin).href);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.evaluate((zoom) => {
      document.documentElement.style.setProperty("--print-zoom", String(zoom));
    }, ZOOM);
    await page.evaluate(({ label, href }) => {
      const email = document.querySelector('a[href^="mailto:"]')?.closest("li");
      const phone = email?.cloneNode(true) as HTMLLIElement | undefined;
      const link = phone?.querySelector("a");
      if (!email || !phone || !link) throw new Error("Found no email to put the phone after.");
      link.href = href;
      link.textContent = label;
      email.after(phone);
    }, PHONE);
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      scale: 1 / ZOOM,
      tagged: true,
    });
    const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length;
    if (pages !== 1) throw new Error(`The resume must fit one page, but takes ${pages}.`);
    return pdf;
  } finally {
    await browser.close();
  }
};

/**
 * Makes /resume.pdf out of the /resume page, so the two can't disagree. A
 * build writes the file; the dev server prints a fresh one on each request.
 */
export const resumePdf = (): AstroIntegration => {
  let site = "";
  return {
    name: "resume-pdf",
    hooks: {
      "astro:config:done": ({ config }) => {
        if (!config.site) throw new Error("resume-pdf needs `site` to be set.");
        site = config.site;
      },
      "astro:server:setup": ({ server }) => {
        server.middlewares.use(PDF, (req, res, next) => {
          // The server keeps the integration it started with. Vite loads this
          // file again after an edit, so the PDF is never an old version.
          server
            .ssrLoadModule(fileURLToPath(import.meta.url))
            .then((module) => (module.print as typeof print)(`http://${req.headers.host}`))
            .then((pdf) => {
              res.setHeader("Content-Type", "application/pdf");
              res.setHeader("Cache-Control", "no-store");
              res.end(pdf);
            })
            .catch(next);
        });
      },
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const { origin } = new URL(site);
        // Open the built files at the site's real address, so that links in
        // the PDF point there. Nothing is fetched from the live site.
        const pdf = await print(origin, (page) =>
          page.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            const file = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
            await route.fulfill({ path: path.join(root, decodeURIComponent(file)) });
          }),
        );
        await fs.writeFile(path.join(root, PDF), pdf);
        logger.info(`Printed ${PAGE} to ${PDF}`);
      },
    },
  };
};
