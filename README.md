# DocSpace

AI-native, local-first desktop workspace for documents + chat.

Product documentation lives in [`../product/`](../product/).

## Stack

- Electron 45.x + electron-vite
- React + TypeScript + Tailwind + Zustand
- TipTap + CodeMirror (Markdown)
- SQLite via Node built-in `node:sqlite`
- npm

## Develop

```bash
npm install
npm run dev
```

Optional ONLYOFFICE Document Server:

```bash
export VITE_ONLYOFFICE_URL=http://localhost:8080
npm run dev
```

## Scripts

- `npm run dev` — start desktop app
- `npm run build` — compile main/preload/renderer
- `npm run typecheck` — TypeScript checks
- `npm test` — unit tests
- `npm run dist` — package for the current OS
- `npm run dist:mac` — macOS DMG + zip
- `npm run dist:win` — Windows NSIS + zip
- `npm run dist:linux` — Linux AppImage + deb + tar.gz (`release/`)

### Linux packages

```bash
npm run dist:linux
```

Artifacts land in `app/release/`:

- `DocSpace-*.AppImage` — portable; `chmod +x` then run
- `docspace_*_amd64.deb` — Debian/Ubuntu install
- `DocSpace-*.tar.gz` — unpacked binary archive

Cross-building Linux from macOS/Windows usually works for AppImage/`tar.gz`; `.deb` may need Linux or Docker if local tooling is missing.

## Notes

- Application UI language: English (i18n catalogs ready for future locales)
- Document viewers/editors support RTL/BiDi content
- **PowerPoint (`.pptx`)** is implemented but **temporarily commented out** in the UI — create/edit wiring is parked. Overview and re-enable steps: [`docs/powerpoint.md`](./docs/powerpoint.md)
- Cursor provider slot is present but marked unavailable without an official API
- See `docs/spikes/` for ONLYOFFICE and Cursor research notes
