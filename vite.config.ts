import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The build lands in dist/. A release attaches it to a tag as manydb-web_<version>.tar.gz, and the engine repository
// pins one of those and embeds it in the binary (see its web.lock and `make web`).
const proxy = { '/api': { target: process.env.MANYDB_API ?? 'http://127.0.0.1:7788', changeOrigin: false } }

// The faces every page is set in are asked for as soon as the app's script has run, while the page waits for the engine's first answer, so the
// text is drawn in them from the start and does not re-flow. Not with a <link rel="preload"> in the page itself: on a slow line the fonts
// then share it with the script, and the browser holds the first frame back for up to 100 ms to wait for them.
// The stylesheet goes to the end of the body: in the head it would hold back the first frame (the background, see index.html).
// The app's script still waits for it, so nothing is drawn unstyled.
const FONTS = [/\/bricolage-grotesque-latin-opsz-normal-[\w-]+\.woff2$/, /\/martian-mono-latin-wdth-normal-[\w-]+\.woff2$/]
const firstPaint: Plugin = {
  name: 'manydb-first-paint', apply: 'build',
  transformIndexHtml: { order: 'post', handler(html, { bundle }) {
    const files = Object.keys(bundle ?? {}), sheet = /\n *<link rel="stylesheet"[^>]*>/
    if (!sheet.test(html)) throw new Error('index.html has no stylesheet to move')
    const fonts = FONTS.map((f) => { const file = files.find((x) => f.test(x)); if (!file) throw new Error(`no font file like ${f} in the build`); return file })
    return {
      html: html.replace(sheet, '').replace('  </body>', () => `    ${sheet.exec(html)![0].trim()}\n  </body>`),
      tags: [{ tag: 'script', injectTo: 'body', children: `document.querySelector('script[type=module]').addEventListener('load', () => { for (const href of ${JSON.stringify(fonts.map((f) => '/' + f))}) document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: '', href })) })` }],
    }
  } },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), firstPaint],
  build: { outDir: 'dist', emptyOutDir: true },
  // changeOrigin must stay off: the API checks Origin against Host.
  server: { proxy },
  preview: { proxy }, // the browser tests serve dist/ this way, in front of a real engine
})
