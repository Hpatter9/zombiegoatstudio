# Studio App: Build Spec

Nov 14, 2026 · Hunter. (The app is named Zombie Mafia Studios, called Zombie Goat Studio until 0.6.1; see `DECISIONS.md` for the answers to the open questions.)

## Overview

Studio is a local desktop app that shows the state of every project Hunter is building on one screen, launches Claude
Code on backlog tasks, and runs an art request queue for images generated in ChatGPT.

It is for one person on one machine. There are no accounts, no server, and no cloud sync.

Goals for v1:

- See where each project stands and what is next in under ten seconds.
- Switch projects without rereading old chats: the status and log files carry the context.
- Start a Claude Code session on a backlog task in one click.
- Track every art asset from request to in-game, with consistent prompts.

## Projects it manages

Studio starts with a few projects, but nothing is hardcoded: a project is any folder Hunter registers.

The private `chronos-assets` repo is registered as a shared asset library, not a project. Art requests can target it so
every game can use the same files.

## Core principle: the repos are the truth

Studio keeps no database of project state. Each project's state lives in a `.studio/` folder inside its own repo as
Markdown and JSON, committed to git.

- Claude Code reads and writes the same files, so the app and the AI never disagree about where a project stands.
- Git gives history for free. Every status change and log entry is a diff.
- The files work without the app. They can be edited by hand, and the app can be rebuilt without losing anything.

Rules the app must follow:

- Watch the files and reload when they change on disk.
- Change only the lines an action touches. Never reformat or rewrite a whole file.
- Preserve anything it does not recognise.
- Write atomically (temp file, then rename).

App-only settings (registered project paths, inbox folder, window state) live in the app's user-data folder, not in any
repo.

## Per-project file layout

Registering a folder creates any of these files that are missing, from templates. Existing files are never overwritten.

```
<project-root>/
  CLAUDE.md              # project brief; Claude Code loads it automatically
  .studio/
    project.json         # name, type, colour, asset folder, links
    STATUS.md            # where things stand right now
    BACKLOG.md           # tasks as a checklist
    LOG.md               # session log, newest first, append-only
    art/
      STYLE.md           # style guide used to build art prompts
      REQUESTS.md        # art requests and their status (requests.json in projects registered before 0.5.0)
      refs/              # reference images
```

| File | Format |
| --- | --- |
| project.json | id, name, type (game or app), color, assetsDir, sharedAssetRepos[], links[] of {label, url} |
| STATUS.md | A `Last updated:` line, then three headings: `## Now`, `## Next`, `## Blocked` |
| BACKLOG.md | Headings `## Now`, `## Next`, `## Later`; tasks as `- [ ] T-012 Title #tag`, with optional indented notes underneath. IDs are sequential per project and never reused |
| LOG.md | One entry per session: `## 2026-11-14 — Title`, then bullets for what was done, decisions made, and follow-ups, plus a `Source:` line (Claude Code session ID, or manual) |
| art/STYLE.md | Headings: `## Look`, `## Palette`, `## Dimensions`, `## Perspective`, `## Prompt preamble`, `## Avoid` |
| art/REQUESTS.md | Markdown, one `### AR-001: title` per request with `**Status:**`, `**Prompt:**`, `**File:**` and `**Target:**` bullets, or a table with Id and Status columns under a group's shared bullets (see the file's header and `src/shared/art.ts`). Status is open, drawn, hold, done or withdrawn. The app also reads `docs/art-requests/REQUESTS.md` and any path project.json lists in `artRequests` |
| art/requests.json (before 0.5.0) | Array of {id, title, kind, size, notes, status, taskId?, target, files[], createdAt, updatedAt}. status is needed, generated, approved or in-game. target is the project's assetsDir or a shared asset repo |

Registering a project also adds this block to its CLAUDE.md, so every Claude Code session follows the same protocol:

```markdown
## Studio protocol
- At the start of a session, read .studio/STATUS.md and the task you were given in .studio/BACKLOG.md.
- At the end of a session, update .studio/STATUS.md and add an entry to the top of .studio/LOG.md.
- Do not tick a task off in BACKLOG.md. Say in the log entry that it is ready for review.
- If you need an art asset that does not exist, add a request to .studio/art/REQUESTS.md with status `open` and carry on with a placeholder. Do not generate final art yourself.
- When you cut a drawn picture into the game, set its request's status to `done (#PR)`.
```

## Screens

Four screens, reached from a left sidebar that lists the projects.

**Home.** One card per project: name and colour, the first line of Now from the status file, the next task, last log
date, open art requests, and any running Claude Code session. Clicking a card opens the project.

**Project page.** Five tabs:

- Overview: the status file, editable in place, plus the latest three log entries.
- Backlog: tasks grouped Now / Next / Later. Add, edit, tick, drag between groups. Each task has Send to Claude Code and
  Add to Today.
- Art: this project's art requests and style guide (see Art pipeline).
- Log: all entries, newest first, with an Add entry button for manual notes.
- Brief: CLAUDE.md, editable.

**Today.** A short cross-project list of tasks Hunter picked for the day, each tagged with its project colour. Stored in
app settings, not in a repo, and cleared by hand.

**Art queue.** Every open art request across all projects, filterable by project and status, with the inbox of
unassigned images alongside.

## Claude Code integration

> **As built (0.6.0):** Hunter works in the cloud, so the app starts **cloud** sessions (`claude --cloud "<prompt>"`)
> and sends follow-ups with `claude -p --cloud <session id>`, using his own Claude Code signed in with his Claude
> account. The terminal and background modes below were not built. See DECISIONS, "Starting Claude from the app".

Studio starts Claude Code sessions; it does not replace the Claude Code interface. Every session runs in the project's
root folder, so CLAUDE.md and the Studio protocol load automatically.

**Launching.** Send to Claude Code on a task builds a prompt from the task ID, title and notes, then starts a session in
one of two modes:

| Mode | How it runs | Use for |
| --- | --- | --- |
| Interactive (default) | Opens a terminal in the project folder running `claude "<prompt>"` | Anything Hunter wants to steer or approve step by step |
| Background | Spawns `claude -p "<prompt>" --output-format stream-json` and shows the output in a session panel | Small, well-defined tasks |

**Tracking.** Each project keeps a session list: task, mode, start time, state (running, finished, failed) and the last
line of output. Background sessions record the session ID from the JSON output so they can be continued with `--resume`.

**Finishing.** When a session ends, the app checks that LOG.md gained an entry. If it did not, a background session's
final result message is appended as the entry; an interactive session prompts Hunter for a one-line note. The task moves
to a Ready for review state (a `#review` tag on its line in the backlog file), and only Hunter ticks it off.

**Permissions.** Background sessions cannot stop to ask for approval, so each project carries an explicit
`--allowedTools` list in app settings. The app never passes a flag that skips permission checks.

Before writing this part, check the current flags in the headless mode guide and the CLI reference it links to. Flags
may have changed since this spec was written.

## Art pipeline (ChatGPT)

> **Changed in 0.5.0 (see DECISIONS.md, "Art"):** Hunter's real workflow is a Markdown request list that Claude
> writes and ChatGPT (or another artist) reads straight from the repo, with Claude cutting the art in. The app reads
> that list and shows what the game ships; it has no inbox, assign or approve step. The steps below are the original
> plan, kept for reference.

Art is generated by hand in ChatGPT. Studio handles everything on either side of that step: what to ask for, how to ask
for it, and where the result goes.

1. **Request.** An art request is created in the app, or by Claude Code adding to requests.json when it hits a missing
   asset. Status: needed.
2. **Copy prompt.** One button puts a complete prompt on the clipboard, assembled in this order: the style guide's prompt
   preamble, look, palette, dimensions and perspective; the request's title, kind, size and notes; then the style
   guide's avoid list. If `art/refs/` has images, the app reminds Hunter to attach them.
3. **Generate.** Hunter pastes the prompt into ChatGPT and saves the image to the inbox folder.
4. **Inbox.** The app watches one inbox folder (configurable) for PNG, JPG and WebP files and shows them as thumbnails.
5. **Assign.** Hunter assigns an image to a request. The app renames it to `<kind>/<request-slug>.<ext>`, moves it into
   the request's target folder, and adds the path to the request's `files[]`. A name clash gets a -v2, -v3 suffix;
   nothing is overwritten. Status: generated.
6. **Approve or redo.** Approve sets the status to approved and adds a line to LOG.md so the next Claude Code session
   knows the asset exists. Redo returns it to needed and keeps the rejected file for reference.
7. **In-game.** Claude Code sets in-game when it wires the asset in; Hunter can also set it by hand.

A backlog task linked to a request (`taskId`) shows a Waiting on art badge until the request is approved.

v1 does no image processing: no background removal, resizing or sprite-sheet slicing.

## Tech stack

Electron, React, TypeScript and Vite, with no database.

- **Main process** owns everything that touches the machine: reading and writing project files, watching folders
  (chokidar), spawning Claude Code, opening terminals.
- **Renderer** is the React UI. It has no direct file or process access and talks to the main process through a typed
  preload bridge (context isolation on, Node integration off).
- **File layer** is a set of small parser/writer modules, one per file type, each with round-trip tests in Vitest: parse
  a file, write it back unchanged, and the bytes must match.
- **Markdown** is handled line by line for the backlog and status files rather than through a full Markdown AST, so
  unrecognised content passes through untouched.
- **Styling** is plain CSS with variables. Dark theme only in v1.

## Build order

Five milestones. Each one ends with a working app and a commit; do not start the next until the check passes.

1. **Shell and project registry.** App window, sidebar, add a project by picking a folder, create missing .studio files
   from templates, home screen with cards.
   - Check: register three folders, quit, reopen; all three cards show. Existing files in those folders are unchanged.
2. **Project files.** Overview, Backlog, Log and Brief tabs with editing; file watching; the file-layer tests.
   - Check: edit BACKLOG.md in a text editor and the app updates within two seconds. Tick a task in the app and git diff
     shows one changed line.
3. **Today view.** Add tasks from any backlog; home cards show the next task.
   - Check: tasks from two projects appear in Today and link back to their backlog.
4. **Claude Code launcher.** Studio protocol block in CLAUDE.md, interactive mode first, then background mode, session
   list, log check on finish.
   - Check: send a small real task from the app; the session starts in the right folder, and when it ends the log has an
     entry and the task shows Ready for review.
5. **Art pipeline.** Style guide editor, requests, copy prompt, inbox watcher, assign, approve, Art queue screen.
   - Check: create a request, copy the prompt, drop an image in the inbox, assign and approve it; the file is in the
     target folder under the right name and the log has a line.

## Out of scope for v1

- Generating art through the OpenAI image API, or any chat with ChatGPT inside the app.
- A chat with Claude inside the app. Claude Code sessions run in their own terminal or as background jobs.
- Image processing of any kind.
- A git interface. The app reads and writes files; commits happen in the terminal or through Claude Code.
- Sync, accounts, multiple users, mobile.
- Time tracking, estimates, due dates.
- Ticking tasks off automatically when a session ends.

The image API and automatic session summaries are the likely first additions once the manual workflow has been used for
a few weeks.
