import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { APP_VERSION, YPEA_TESTED } from "../engine/run.ts";
import { DOC_PAGES, address, frameDocs, redirect } from "./docs-frame.ts";

/**
 * The policy of every built page (L9). Workers, the code editor and the CEC data are files of the site, and pictures are made
 * from blob and data addresses. 'unsafe-eval' stays: the translator of the language (engine/lang) makes a function of the
 * checked JavaScript of a project, also on the page (the landscapes of the benchmark gallery, and a reference solution resized with its variables).
 */
const CSP = "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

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
    {
      // The browser itself holds the app and the documentation to their promise: no request to another site and no script
      // that is not a file of the site. Built pages only, because the development server adds inline scripts. Styles may be
      // inline: the report opens in a tab from a blob address, which takes this policy too, and its styles are in the page.
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: (html) => html.replace("<meta charset=\"utf-8\" />", `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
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
