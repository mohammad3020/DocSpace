# Spike: Office formats (DOCX / XLSX)

## DOCX — dual editor modes (no Document Server)

Two tabs in the center panel:

1. **Simple** — TipTap HTML round-trip (`mammoth` → TipTap → `html-to-docx`). Best for AI edits.
2. **Word** — `docx-react-viewer` (`WordEditor`) loads/saves native `.docx` bytes. Better Word-like UX/fidelity.

Mode switch saves the current editor first, then reloads.

## XLSX — still TBD

`OfficeEditor` scaffold for ONLYOFFICE remains for `.xlsx` only until a spreadsheet path is chosen.

## Exit criteria

- [x] Create/open/edit/save DOCX inside DocSpace without external server
- [ ] RTL content remains readable/editable in DOCX
- [ ] XLSX in-app edit path decided and shipped
- [ ] No silent catastrophic format corruption on common docs
