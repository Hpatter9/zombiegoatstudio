# Decisions

Answers to the spec's open questions (2026-11-14), and choices made while building.

## From Hunter

- **Operating system:** Windows.
- **Name:** Zombie Goat Studio (this repo, `Hpatter9/zombiegoatstudio`).
- **Terminal for interactive sessions:** Windows Terminal (`wt.exe -d <folder>`), falling back to PowerShell when `wt` is missing.
- **Send to Claude Code default:** interactive.
- **Where approved art lands:** chosen per request. A request defaults to its project's `assetsDir`, and can target a
  registered shared asset library (such as `chronos-assets`) instead.
- **First projects to register:** `chronos-godot`, `legends-of-the-fall`, `forefront-hub`. (The spec's "Little Wayfarers"
  and the PixiJS town builder are out of date: Little-Town is frozen and the town builder now lives in chronos-godot.)
- **Project folder paths:** not hardcoded. Each project is added with a folder picker.

## Made while building

- **Tooling:** electron-vite builds main, preload and renderer. The templates in `templates/` are bundled into the
  main process as raw strings (`src/main/templates.ts`), so the packaged app needs no extra files.
- **Default inbox:** `%USERPROFILE%\Zombie Goat Studio\Inbox`, changeable in settings (milestone 5).
- **Settings file:** `%APPDATA%\Zombie Goat Studio\settings.json`. If it can't be read, the broken file is copied aside
  as `settings.json.broken-<time>` rather than lost.
- **New files are created without ever replacing one:** written in full under a temp name, then hard-linked into place
  (which fails if the name is taken), with an exclusive create as the fallback on drives that can't link.
- **Registering a project** creates `CLAUDE.md` only if it's missing. The Studio protocol block is added to `CLAUDE.md` in
  milestone 4, as the build order says.
- **Open art requests** on a card count `needed` and `generated`.
- **A missing project id** falls back to the folder name, so it stays put if the display name is edited.
- **Removing a project** only forgets it; its folder and `.studio` files are left alone.
- **Edits are sent as actions, not files.** The renderer sends "tick T-012" or "add a task to Next"; the main process
  reads the file fresh, changes those lines and writes it back, one edit at a time per file. An edit made in a text
  editor in the meantime is never lost. CLAUDE.md is the exception (edited whole): saving is refused if it changed on
  disk since editing began.
- **New task ids** are one more than the highest `T-` number anywhere in BACKLOG.md. There is no delete in the app, so
  an id is never handed out twice; deleting by hand can free the top id.
- **Editing a STATUS.md section** sets its `Last updated:` line to today (added above the first heading if missing).
- **Manual log entries** are `## <today> — <title>`, one bullet per line, then `Source: manual`, added above the
  newest entry.
- **Tasks above the first heading** in BACKLOG.md show under Now but stay where they are in the file.
- **File watching** uses chokidar on each project's `.studio/` folder and `CLAUDE.md`, batched for 150 ms.
