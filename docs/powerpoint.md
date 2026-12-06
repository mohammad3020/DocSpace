# PowerPoint (`.pptx`) — parked / commented out

**Status:** Implemented in code, **temporarily disabled** in the product UI.

DocSpace already has a PowerPoint path parallel to Word (`docx`) and Excel (`xlsx`). The create/open/edit surfaces are commented out for now so the feature does not ship until it is ready to re-enable.

## What we have

| Area | What it does |
| --- | --- |
| **Create** | New File → Presentations → PowerPoint (`.pptx`) via blank OOXML seed (`PptxHandler.createBlank`) |
| **Detect / open** | `.pptx` → document kind `pptx`; empty files repaired to a blank deck |
| **Editor** | Native slide editor via `pptx-react-viewer` (`PowerPointViewer`) |
| **Modes** | Preview (read-only) and PowerPoint (editable), same idea as Word/Excel dual modes |
| **Save** | Binary write + autosave registry (`pptx-powerpoint-save`), Cmd/Ctrl+S through app store |
| **RTL** | Direction sniff via `preparePptx` / `pptx-rtl` (chrome RTL; full OOXML RTL rewrite still limited) |
| **Search cache** | Slide text extracted with `inspectPresentationText` on open/save |
| **Styles** | Prebuilt Tailwind v4 CSS from the viewer, copied as a static asset (not re-run through our Tailwind v3 PostCSS) |

## Key files (kept in tree)

- `src/renderer/src/features/editor/PptxPowerPointEditor.tsx` — React host for `PowerPointViewer`
- `src/renderer/src/features/editor/pptx-powerpoint-save.ts` — save registry for dirty tabs
- `src/main/pptx-service.ts` — blank deck + text extract
- `src/main/pptx-rtl.ts` — direction prepare
- IPC / preload: `preparePptx`
- New File category + glyphs in `FileExplorer.tsx` (commented)
- Mode switch + mount in `DocumentEditor.tsx` (commented)
- Save/open defaults in `app-store.ts` (commented)
- Vite CSS sync plugin in `electron.vite.config.ts` (commented)
- Stylesheet link in `src/renderer/index.html` (commented)

## Dependencies (still in `package.json`)

- `pptx-react-viewer` (+ peers such as `framer-motion`, `react-icons`, `jspdf`, `jszip`, `fast-xml-parser`)
- `ooxml-core` (blank presentation / text inspect)

## How to re-enable

1. Uncomment the Presentations category and related types/icons in `FileExplorer.tsx`.
2. Uncomment `PptxPowerPointEditor` import, `PPTX_MODES`, toolbar, and mount in `DocumentEditor.tsx` (remove the temporary placeholder message).
3. Uncomment PowerPoint save + default open mode in `app-store.ts`.
4. Uncomment `syncPptxViewerCss()` / `pptxViewerCssPlugin()` in `electron.vite.config.ts` and the `<link>` in `index.html`.
5. Fully quit the app and restart `npm run dev` so preload IPC (`preparePptx`) is loaded.
6. Confirm Preview / PowerPoint modes, create blank `.pptx`, edit, autosave, and RTL chrome.

## Known caveats (from the parked implementation)

- Viewer callbacks (`onDirtyChange`, etc.) must stay **referentially stable** — unstable props caused a React “Maximum update depth exceeded” loop.
- Viewer CSS must **not** go through the app’s Tailwind v3 PostCSS pipeline.
- Production renderer build may need a larger Node heap (`NODE_OPTIONS=--max-old-space-size=8192`) because the OOXML/PPTX bundle is large.
- There is no TipTap-style “Simple” text round-trip for decks (native PowerPoint mode only), unlike Word/Excel.
