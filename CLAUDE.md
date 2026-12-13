# Zombie Mafia Studios

Electron + React + TypeScript + Vite (electron-vite) desktop app for Windows. Read `docs/SPEC.md` (the build spec) and
`docs/DECISIONS.md` before changing behaviour; the README lists which milestone is next.

- Main process owns all file and process access; the renderer talks to it only through `window.studio`
  (`src/shared/api.ts`, `src/preload/index.ts`). Context isolation on, Node integration off, sandbox on.
- Project files are the truth. Change only the lines an action touches, keep anything unrecognised, keep the file's line
  endings, and write atomically (`src/main/fsAtomic.ts`). Never overwrite an existing file when scaffolding.
- Parsers and writers live in `src/shared/` with round-trip tests: parse, write back, bytes must match.
- Check your work: `npm run typecheck`, `npm test`, `npm run build`.
- Never pass Claude Code a flag that skips permission checks.
- Bump `version` in `package.json` with every update you ship (`npm version <x.y.z> --no-git-tag-version`, which also
  updates package-lock.json): minor for a new feature or milestone, patch for a fix. The app shows it under its name in
  the sidebar, and the Windows zip is named after it. Note the new version in the commit message.
