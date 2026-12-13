# Zombie Mafia Studios

A local desktop app (Windows) that shows every project Hunter is building on one screen, launches Claude Code on backlog
tasks, and runs the art request queue for images made in ChatGPT. One person, one machine: no accounts, no server.

The repos are the truth: each project's state lives in its own `.studio/` folder as Markdown and JSON, committed to git.
See `docs/SPEC.md` for the full spec and `docs/DECISIONS.md` for the answers to its open questions.

## Run it

```bash
npm install
npm run dev        # the app with hot reload
npm test           # the file layer's tests (Vitest)
npm run typecheck
npm run build      # into out/; npm start runs the built app
npm run dist:win   # Windows zip into release/ (unzip, run Zombie Mafia Studios.exe)
```

## Progress

1. **Shell and project registry**: done. Window, sidebar, add a project by picking a folder, missing `.studio` files
   created from `templates/`, home cards, shared asset libraries.
2. **Project files**: done. Overview (status sections editable in place, latest log), Backlog (add, edit, tick, drag
   between groups), Log (all entries, add a manual one), Brief (CLAUDE.md). Files are watched and the app reloads
   when they change on disk.
   - Projects can come from GitHub instead of a folder: edits are saved as small commits, and the app checks for
     new pushes every 45 seconds.
   - Claude activity: what Claude is doing in each project, from the `claude/` branches its cloud sessions push to on
     GitHub, on a Claude tab and in a "Claude right now" panel on Home. (Local session logs were read too until 0.4.0.)
   - UI pass: project health, a home dashboard with totals and recent activity, a board view for the backlog, a Ctrl+K
     command menu and keyboard shortcuts (press `?` in the app).
3. **Today view**: done. Pick tasks from any backlog (Add to Today on a task, or + Add tasks on the Today screen).
   Ticking one there ticks it in the project's BACKLOG.md; Open in backlog jumps to the task. Home shows Today too.
   The version number is shown under the app's name in the sidebar.
   - Repo info (0.3.0): each project's real name, description, engine and tech, version and icon are read from the
     repo itself (project.godot, package.json, README, icon files), along with recent commits, open pull requests and
     issues. Health counts commits as well as log entries.
4. **Claude Code launcher**: started in 0.6.0. Send to Claude on a backlog task or an art request starts a Claude Code
   cloud session for the project's repo with Hunter's own Claude Code, signed in with his Claude account, so it runs on
   his subscription. Follow-ups are sent from the Claude tab; replies are read on claude.ai/code.
5. **Art**: started in 0.5.0. Art requests are read from the request list in each repo (`.studio/art/REQUESTS.md`,
   `docs/art-requests/REQUESTS.md`, or a path in project.json's `artRequests`) and shown on each project's Art tab and
   in the Art queue, with the art each finished request brought in. The Art tab's In the game view shows every image
   in the folders the game ships.

## Layout

```
src/main/       Electron main: window, settings, registering projects, IPC
src/preload/    the typed bridge (window.studio)
src/renderer/   React screens and components
src/shared/     types, the bridge's interface, line-by-line parsers and writers (backlog, status, log)
templates/      starter files for a newly registered project
test/           Vitest
```
