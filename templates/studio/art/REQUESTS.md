# Art requests

Every art request for this project, newest group last. Zombie Mafia Studios reads this file and shows each request on the
project's Art tab and in the Art queue. Point ChatGPT (or another artist) at this file to draw them; the style rules
are in `STYLE.md` beside it.

Each request is a `###` heading with an id and a title, then bullets. Keep this shape so the app can read it:

```
## A group heading (optional): what these requests are for

### AR-001: what it is, in a few words
- **Status:** open
- **Where:** where the game shows it, and the stand-in used now.
- **Spec:** size at game size, frames and facings, background.
- **References:** `path/to/an/image.png` in this repo.
- **Prompt:** "The prompt to give the artist."
- **File:** `name_to_hand_over.png`. **Target:** `path/in/the/game/name.png`.
```

Status is one of `open` (to draw), `drawn` (drawn, waiting to be cut in), `hold` (don't draw yet), `done` (in the
game; add the pull request, e.g. `done (#12)`) or `withdrawn`. A group of similar requests can share one set of
bullets and list the requests in a table with `Id` and `Status` columns.

