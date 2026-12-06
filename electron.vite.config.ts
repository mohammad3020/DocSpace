import { createRequire } from 'module'
import { copyFileSync, mkdirSync } from 'fs'
import { dirname, resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)

/**
 * pptx-react-viewer ships a prebuilt Tailwind v4 stylesheet. Our PostCSS stack
 * is Tailwind v3 and rejects `@layer base` without `@tailwind base`. Copy the
 * CSS into the renderer public folder so Vite serves it as a static asset.
 *
 * PowerPoint is temporarily disabled — see docs/powerpoint.md. Re-enable with
 * the sync call + plugin below when wiring the editor back in.
 */
function syncPptxViewerCss(): void {
  const outCss = resolve(__dirname, 'src/renderer/public/pptx-viewer.css')
  const cssPath = require.resolve('pptx-react-viewer/styles')
  mkdirSync(dirname(outCss), { recursive: true })
  copyFileSync(cssPath, outCss)
}

// PowerPoint — temporarily disabled; see docs/powerpoint.md
// syncPptxViewerCss()

// Kept for re-enable; intentionally unused while PowerPoint UI is commented out.
function pptxViewerCssPlugin(): Plugin {
  return {
    name: 'pptx-viewer-css',
    buildStart: syncPptxViewerCss,
    configureServer: syncPptxViewerCss
  }
}
void pptxViewerCssPlugin

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    resolve: {
      // TipTap (@tiptap/pm) and Word/Excel (ooxml-*) each pull prosemirror-view.
      // Duplicate copies break DecorationSet instanceof checks → localsInner crash.
      dedupe: [
        'prosemirror-model',
        'prosemirror-state',
        'prosemirror-transform',
        'prosemirror-view'
      ],
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared'),
        'prosemirror-model': resolve('node_modules/prosemirror-model'),
        'prosemirror-state': resolve('node_modules/prosemirror-state'),
        'prosemirror-transform': resolve('node_modules/prosemirror-transform'),
        'prosemirror-view': resolve('node_modules/prosemirror-view')
      }
    },
    publicDir: resolve(__dirname, 'src/renderer/public'),
    // PowerPoint CSS plugin — temporarily disabled; see docs/powerpoint.md
    // plugins: [react(), pptxViewerCssPlugin()],
    plugins: [react()],
    // ooxml-ui Excel ships code-splitting workers; IIFE is invalid for those.
    worker: {
      format: 'es'
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html')
        }
      }
    }
  }
})
