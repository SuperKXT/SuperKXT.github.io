import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Tests run in headless Chromium: screenshot recognition draws its reference
// alphabet on a canvas, so it needs a real browser.
export default defineConfig({
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: "chromium" }],
    },
  },
});
