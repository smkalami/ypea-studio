import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { APP_VERSION, YPEA_TESTED } from "../engine/run.ts";
import { DOC_PAGES, address, frameDocs, redirect } from "./docs-frame.ts";

export default defineConfig({
  // Relative, so one build works at the root of the domain and under a repository subpath.
  base: "./",
  plugins: [
    react(),
    {
      // The pages of the documentation are static HTML, each inside the same frame. It goes in first, so that its script and styles are built.
      name: "frame-of-the-documentation",
      transformIndexHtml: { order: "pre", handler: (html, context) => frameDocs(html, context.path) },
      // The old addresses, guide.html and guide-<slug>.html, still lead to their page (owner feedback F65).
      generateBundle() {
        for (const page of DOC_PAGES) this.emitFile({ type: "asset", fileName: page.slug ? `guide-${page.slug}.html` : "guide.html", source: redirect(page) });
      },
    },
    {
      // The guide is static HTML. Its two version numbers come from the engine, so they cannot go stale.
      name: "versions-in-pages",
      transformIndexHtml: (html) => html.replaceAll("%APP_VERSION%", APP_VERSION).replaceAll("%YPEA_TESTED%", YPEA_TESTED),
    },
  ],
  build: {
    // the data files of the CEC suites stay files of their own, fetched when needed, never text inside a script
    assetsInlineLimit: (file: string) => (file.endsWith(".bin") ? false : undefined),
    rollupOptions: { input: ["index.html", ...DOC_PAGES.map((page) => `${address(page).slice(2)}index.html`)] },
  },
  worker: { format: "es" },
  // The engine and the examples live one folder up.
  server: { fs: { allow: [".."] } },
});
