# Decisions

Answers to the spec's open questions (2026-11-14), and choices made while building.

## From Hunter

- **Operating system:** Windows.
- **Name:** Zombie Mafia Studios since 0.6.1 (Zombie Goat Studio before). The repo is still `Hpatter9/zombiegoatstudio`.
  Where `%APPDATA%\Zombie Goat Studio` holds the settings and the new folder doesn't, the app keeps using the old
  folder (not moved, because it holds the key that protects the GitHub token), so projects, Today and the GitHub
  sign-in carry over. Projects registered before still have the old starter Now line,
  which still counts as not written.
- **Terminal for interactive sessions:** Windows Terminal (`wt.exe -d <folder>`), falling back to PowerShell when `wt` is missing.
- **Send to Claude Code default:** interactive.
- **Where approved art lands:** chosen per request. A request defaults to its project's `assetsDir`, and can target a
  registered shared asset library (such as `chronos-assets`) instead.
- **First projects to register:** `chronos-godot`, `legends-of-the-fall`, `forefront-hub`, and the mech game SCRAPFALL
  (`Zombiegoat-studios-mechs`, added 2026-12-10; its `.studio` files are on that repo's `claude/studio-files` branch). (The spec's "Little Wayfarers"
  and the PixiJS town builder are out of date: Little-Town is frozen and the town builder now lives in chronos-godot.)
- **Project folder paths:** not hardcoded. Each project is added with a folder picker.

## Made while building

- **Tooling:** electron-vite builds main, preload and renderer. The templates in `templates/` are bundled into the
  main process as raw strings (`src/main/templates.ts`), so the packaged app needs no extra files.
- **Default inbox:** `%USERPROFILE%\Zombie Mafia Studios\Inbox`, changeable in settings (milestone 5).
- **Settings file:** `%APPDATA%\Zombie Mafia Studios\settings.json` (or the old Zombie Goat Studio folder, see Name). If it can't be read, the broken file is copied aside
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

## UI pass (2026-12-10)

Borrowed from studio and planning tools: Codecks (decks that show counts and blocked cards at a glance), HacknPlan
(board view, percent complete), Linear (Ctrl+K command menu, shortcuts with a `?` list, project health).

- **Health** is worked out from the files, never stored: Blocked if STATUS.md has a line under Blocked (other than
  "None"), otherwise by the newest log entry: Active within 3 days, Quiet within 14, Stale after that.
- **Home** shows totals (open tasks, ready for review, blocked, stale) that also filter the cards, sorts by "needs
  attention" (blocked, then waiting on review, then stalest), and lists recent log entries across every project.
- **Backlog** defaults to a board (Now / Next / Later columns) with a list view, a text filter and tag filters. The
  layout choice is remembered in the renderer's local storage, which is app state, not project state.
- **Shortcuts:** Ctrl+K, Alt+1…9 (projects), Ctrl+1…5 (tabs), G then H / T / A, N (new task), B (board or list), `?`.

## GitHub projects (2026-12-10)

- **A project can be a GitHub repo instead of a folder.** Add project offers both. A GitHub project is keyed
  `github:owner/repo` in settings, with the branch it uses (the repo's default unless another is given).
- **Same files, same rules.** The app reads `.studio/` and `CLAUDE.md` through the GitHub API. Each edit reads the file
  fresh, changes only its lines and saves it as one commit (`Studio: tick T-012`, `Studio: add T-013 to Next`, ...).
  If the file changed on GitHub in between, the edit is redone once on the new text; CLAUDE.md is refused instead.
- **Registering a repo** adds any missing Studio files in one commit and never touches existing ones.
- **Refreshing:** no file watching on GitHub. The app checks each GitHub project's branch head every 45 seconds while
  the window is focused, and when it gains focus, and reloads a project whose head moved.
- **Token:** a fine-grained personal access token (Contents: read and write), checked with GitHub and stored encrypted
  with Electron's safeStorage (Windows DPAPI). If the OS can't encrypt, it is kept in memory only. With no saved
  token, the app uses the GitHub CLI's (`gh auth token`) if it is signed in.
- **Limits:** a GitHub project has no folder, so Open folder becomes Open on GitHub, and the Claude Code launcher
  (milestone 4) and the art pipeline's file moves (milestone 5) will need a folder project.

## Claude activity (2026-12-10)

Two sources, shown side by side on a project's Claude tab so they can be compared:

- **On this PC:** Claude Code's session logs, `%USERPROFILE%\.claude\projects\*\<session>.jsonl` (or
  `CLAUDE_CONFIG_DIR`). The app reads the first 64 KB and last 256 KB of each log changed in the last 14 days, and
  watches the folder. A session belongs to a folder project if it ran in that folder; to a GitHub project if it ran in
  any clone of that repo (matched by the clone's GitHub remote). Working: the log changed in the last 3 minutes and the
  turn hadn't ended (a `stop_hook_summary` record ends a turn). Waiting: the turn ended, within a day. Idle: older.
  This reads a format Claude Code doesn't document, so it may need updating when Claude Code changes.
- **In the cloud:** the repo's `claude/` branches through GitHub, each with its newest commit, any open pull request,
  and the `Claude-Session:` link from the commit message. Working: pushed in the last 20 minutes. Checked at most every
  40 seconds per repo; commit details are cached by sha. Folder projects use their GitHub remote.
- **0.4.0: cloud only.** Hunter works entirely in Claude Code's cloud sessions, so the "On this PC" source was
  removed: the app no longer reads or watches the local session logs, and the Claude tab and Home panel show only
  `claude/` branches.
- Home has a "Claude right now" panel (anything from the last day, working first) and cards show "Claude working".
- The Claude tab sits after Backlog, so the tab shortcuts are now Ctrl+1…6.

## Every action has a button

Keyboard shortcuts are optional extras. Anything a shortcut does can also be done with the mouse: the sidebar has
Search, GitHub account and Keyboard shortcuts; the Backlog has + New task, an Add task button, and a Move menu on each
task as well as drag and drop; dialogs and the search menu have a close button. Shortcut hints are kept out of the
main screens and live in the Keyboard shortcuts list.

## Today

- The list in settings holds only project + task ID + when it was picked. Titles, notes and ticks are read from the
  project's BACKLOG.md every time, so a task renamed or ticked anywhere shows correctly, and a deleted ID shows as
  "no longer in BACKLOG.md" with a Remove button.
- Ticking in Today is the same edit as ticking in the backlog (one changed line, or one commit for a GitHub project).
- Nothing is cleared automatically. Clear ticked takes off tasks ticked in their backlog; Clear all empties the list.
  Tasks picked on an earlier day say when they were picked. Removing a project takes its tasks off Today.
- Order is set with ↑ and ↓ buttons.

## Version number

`package.json` `version` goes up with every update (minor for a feature, patch for a fix). It is built into the
renderer as `__APP_VERSION__`, shown under the app name in the sidebar, and names the Windows zip.

## Reading the repo itself

The Studio files say where a project stands; the repo says what it is and how busy it is. Both are shown.

- **Name:** project.json's name wins once it has been changed. While it is still the placeholder made from the
  folder or repo name ("Chronos godot"), the app shows the repo's own name: `config/name` in project.godot, then
  `productName`/`displayName` in package.json, then the README's first heading. The project page offers to save it
  into project.json (one line, or one commit). New projects get the detected name and type when registered.
- **Type:** game if there is a project.godot or a game library (PixiJS, Phaser, three.js); otherwise app. Shown in
  place of project.json's type only while the name is still the placeholder.
- **Icon:** project.json `icon` (a repo path) if set, then project.godot's `config/icon`, then files named like
  icon/logo/app-icon/favicon, preferring shallow PNG/SVG and skipping samples, notes, references, tests, build output
  and dependencies. PNG and JPEG are shrunk to 128 px in the main process; SVG and ICO are passed through if small.
- **Activity:** the newest 100 commits (GitHub commits API, or `git log` for a folder), drawn as 14 days of bars.
  Open pull requests and issues come from GitHub (for a folder, through its GitHub remote).
- **Health** uses the latest of the last commit and the last log entry.
- **Cost:** a GitHub repo is read again only when its branch head moves (the file tree is one call per head), and
  at most every 3 minutes otherwise, for pull requests. A folder is read again when its Studio files change, or every
  3 minutes.
- **Template status:** the starter Now line ("Registered with Zombie Mafia Studios…", or the old Zombie Goat Studio wording) counts as not written: cards show
  the repo's description instead, and the Overview asks for a real one.
- **Placeholder names (0.3.1):** a name counts as the placeholder when it equals the title of its own project.json
  `id` (exact, so "SCRAPFALL" with id "scrapfall" counts as chosen), or the title of the folder's name. The id check
  matters because a project registered from GitHub and later used from a folder with a different name still has
  the repo-made name.
- **Folder listing (0.3.1):** level by level, keeping only files that can matter (possible icons, project.godot,
  package.json, READMEs, one file per telling extension), so big art or docs folders can't hide them. package.json,
  the README and the icon named by project.godot or project.json are also read directly.
- **Behind GitHub (0.3.1):** for a folder with a GitHub remote, if GitHub's default-branch head is a commit the
  folder's repo doesn't have, the card and project page say so and suggest a pull. Projects page "About" says where
  the name and icon were read from, with a Read the repo again button.
- **Big GitHub repos (0.3.2):** GitHub's whole-tree request can time out or be refused for a repo with tens of
  thousands of files, and everything read through it (name, README, icon, tech) failed with it. Now that request has
  a 25 s limit; if it fails or comes back truncated, the app lists the root and the folders under it two levels deep
  (at most 60 requests), and reads any file missing from that list by its path. The list is kept per commit, so it
  is fetched once per push, not on every refresh.

## Art (0.5.0)

- **Requests are a Markdown list in the repo**, because that is how Hunter works: a Claude session writes the request
  list, ChatGPT (or another artist) reads it straight from GitHub, and a Claude session cuts the delivered art in and
  marks the request done. The app reads `.studio/art/REQUESTS.md`, `docs/art-requests/REQUESTS.md` (Chronos's list),
  the older `.studio/art/requests.json`, and any path project.json names in `artRequests`. It does not write them.
- **Format** (Chronos's, which the starter file documents): `### AR-001: title` then `**Status:**`, `**Prompt:**`,
  `**File(s):**`, `**Target:**`, `**References:**` fields; or a table with Id and Status columns under a `##` group
  whose bullets are shared by every row (a target like `…/<body>/<move>.png` is filled from the row's columns). Code
  blocks are skipped. Statuses: open (also needed), drawn (also generated), hold, done (also approved, in-game),
  withdrawn.
- **"In the game" means the folders the game ships**, not what the code references: Chronos builds most image paths
  at run time (`res://art/foes/{name}.png`), so only about 3% of its images are named in code. The art roots are each
  Godot project's folder, or `src`, `public`, `assets`… for a web game; inside them, folders named docs, notes,
  samples, art-source, source, raw, refs, references, originals, drafts, wip, unused, old, archive, tools, tests,
  pixellab, addons and build output are left out, as are folders with a `.gdignore`. Art made but not used lives in
  folders like those in Hunter's repos, so it stays out.
- A done request shows the images its targets name that are in the game, so a request and its art are reviewed side
  by side.
- **Images** are served to the window by the main process as `studio-art://image/?p=<project>&f=<path>`, only for
  registered projects and image files inside them. GitHub images are fetched by blob and kept in
  `<userData>/art-cache/<blob sha>`, so each is downloaded once. When GitHub won't give a big repo's whole tree, the
  art folders are walked one by one (up to 1,500 folders), and the result is kept per commit.
- New projects get `.studio/art/REQUESTS.md` (with the format at the top) instead of requests.json, and their
  CLAUDE.md gets an Art section telling Claude where to write requests.

## Starting Claude from the app (0.6.0)

- **Cloud sessions on the subscription.** Send to Claude (on a backlog task or an art request) and Start a session (on
  the Claude tab) run Hunter's own, unmodified Claude Code: `claude --cloud "<prompt>"` starts a cloud session for the
  repo, and `claude -p --cloud <id> --output-format json` (message on stdin) sends a follow-up. Claude Code must be
  signed in with his Claude account (`claude auth login`); the app checks `claude auth status` before each start and
  refuses an API key login. It never signs in for him and never sees his credentials.
- **No API billing by accident.** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the
  Bedrock/Vertex/Foundry switches are removed from the environment Claude Code runs in.
- **No permission-skipping flags**, and Claude Code is run directly (never through cmd.exe); an npm `claude.cmd` is
  resolved to the `claude.exe` beside it. Where Claude Code isn't on PATH, Hunter can choose claude.exe once.
- **Which repo.** `--cloud` takes the repo and branch from the folder it runs in. A folder project runs in its folder.
  A GitHub project runs in a launch copy, `<userData>/launch/<owner>--<repo>`: a shallow, blobless clone with an empty
  sparse checkout (no files on disk, clean status), updated to the branch's head before each start. The app's GitHub
  token is passed to git through `GIT_CONFIG_*` environment variables, never on the command line or on disk.
- **Prompts** name the task or request and end with the Studio habits (read STATUS.md first, update STATUS.md and
  LOG.md, mark the task `#review` rather than ticking it). The prompt is shown and editable before it is sent.
- **What the app keeps**: each session it started (id, link, project, task or request, messages sent), in settings.
  Replies are not readable outside claude.ai, so each session links there; its branch shows under In the cloud as
  before.

