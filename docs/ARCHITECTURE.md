# Architecture

This document says what each part of the repo does, and what it must not know about. Read it before you add a file or an import.

Some rules describe the agreed design, not the current code. [Where the code doesn't match yet](#where-the-code-doesnt-match-yet) lists the known gaps.

## Three programs

The plugin is three programs that run in three places.

| Program | Source | Runs in | Built to |
| --- | --- | --- | --- |
| The mod | `src/mod` | The Claude desktop app | `plugin/hooks/register.js` |
| The page server | `src/server` | A Node process on this Mac | `plugin/server.js` |
| The page | `src/web` | A tab in Claude's Browser pane | `plugin/page` |

Two more folders support them:

- `src/shared` holds only what more than one program uses.
- `bench` measures a built page against the real Rex app.

The programs start in this order:

1. You run `/rex-pane`. The mod starts the page server if it isn't running.
2. The page server prints one line of JSON with its address. The address contains a secret token.
3. The mod adds the folder and a label to the address, then opens it in the Browser pane.
4. The page opens one control socket, and one data socket for each terminal that it shows. All of them go to the page server.
5. The page server checks the path, the token, and the `Origin` header, then forwards the socket to Rex.

## What each program must not know

**The mod knows nothing about Node or the browser.** It reaches the outside world only through the `$` engine that Claude passes in.

**The page server knows nothing about Rex's messages.** It checks who is connecting, then copies bytes in both directions. It never reads a frame.

**The page knows nothing about where Rex is.** It talks only to the page server.

**`src/shared` knows nothing about Node or the browser.** All three programs load code from it.

The type configs enforce part of this. Each folder has its own `tsconfig.json`:

| Folder         | Browser types | Node types |
| -------------- | ------------- | ---------- |
| `src/mod`      | No            | No         |
| `src/server`   | No            | Yes        |
| `src/shared`   | No            | No         |
| `src/web`      | Yes           | No         |
| `src/web/core` | No            | No         |
| `bench`        | Yes           | Yes        |

A lint rule stops the mod, the page server, the page, and `src/shared` from importing `bench` or another program. They share code only through `src/shared`.

Keep `bench` and `src/server` in separate configs. `bench` loads the types of xterm.js, and those load the browser types for every file in the same config.

## Rules for behavior

- The pane keeps its own current tab, focus, and zoom. It never changes Rex's, because that would also move the user's Rex app.
- A hidden page never creates a Rex session. Otherwise every folder opened in Claude would get one.
- The mod opens or closes the pane only for `/rex-pane`, or for a button under its answer. It may reload a tab that is already open, when the page server has a new address.
- When `/rex-pane` works, the mod shows a toast and leaves no answer in the chat. A problem stays in the chat, because the person may need time to read it. A problem that a press can solve gets a button. The button only opens Rex and never closes it, because an old message can stay in the chat after Rex is open. `src/mod/answer.ts` has the texts and the buttons.
- The mod uses the app's own toast and button, without colors or sizes of its own, so that they match the app.
- Claude's Browser tools must not touch the Rex tab, because they could type into the user's shell. `src/mod/guard.ts` refuses those calls. The mod also refuses a call when that check fails. The app can hide a tab's address, and such a tab could be Rex, so the mod refuses calls on it too. A call that names no tab acts on the tab in front, so the mod refuses it while Rex is open. A `serverId` doesn't name a tab.
- The mod works only in the Claude desktop app, because other places have no Browser pane. Elsewhere it starts nothing, and `/rex-pane` says where it works. `src/mod/register.ts` reads `CLAUDE_CODE_ENTRYPOINT` to find out.
- The page sends input only while it is attached to the session. Rex refuses input on a connection that isn't attached. Until then the page keeps typed keys. It never keeps mouse input, because a late click could land on something else.
- The page never sends a key twice, because that could run a command twice.
- While Rex is disconnected, the buttons that need Rex are disabled. A shortcut that needs Rex shows a notice. The page never saves the action for later, because a pane that closes by itself could surprise the person. Zoom, focus, and the current tab belong to the page, so they still work.
- The page never sends the rest of a line when a piece may be missing. If a write fails, it discards what the person types until the page is attached again and the person has paused for a second. It also shows a notice. Otherwise `rm -rf ./build` could run as `rm -rf /build`.
- The page tells Rex when a pane gets or loses the keyboard. This doesn't go through the queue of typed keys, because a failed message there discards what the person types.
- The page server never passes the token, cookies, or the `Origin` header on to Rex.

## Boundaries that other code depends on

Change these with care, because something outside the program relies on each one.

- **Rex's protocol.** Rex owns it. `src/web/api.ts` describes its messages, and `src/web/rex/client.ts` names the API revision. `src/web/rex/from-protocol.ts` turns its answers and events into the page's own types. `src/web/rex/handshake.ts` and `src/web/stream.ts` know the layout of the data socket's bytes.
- **Ghostty's snapshot format.** Rex starts each new connection with a snapshot in this format. `src/web/rex/snapshot.ts` reads the colors that programs changed from it, because no call of Rex's API returns all of them. It reads version 1 only. If Rex moves to another version, the pane still works, but it shows the theme's colors when it opens again.
- **The agreements between the three programs.** These are the greeting line, the fields in the page's address, and the routes of the page server. `src/shared/page-protocol.ts` defines them. The programs ship together, so one change can update every side.
- **The remembered sessions.** The page server writes one `.session` file for each folder. The file's name is the SHA-256 hash of the folder's path, and its content is the session's ID. These files outlive a release, so a new version must still read the old ones.
- **The install address.** People install `rex-pane@ewhanhan` from the `release` branch. `.claude-plugin/marketplace.json` names the branch, and `.github/workflows/release.yml` fills it with the built mod. Don't rename the plugin, the marketplace, or the branch, because people who already installed the mod would stop getting updates.
- **The inside of xterm.js.** `src/web/replies.ts` listens to an internal event, and `vite.config.ts` corrects two functions. The version is pinned for this reason. When you update it, the build and the tests stop if these parts are gone. Also try mouse hover by hand, because an open pull request of xterm.js (6430) stops counting it as typed input.

Nothing else is a boundary. In particular, `PluginState["rex-pane"]` in `plugin/types` is the mod's own note about its open tab. The note can be missing while the tab is open. Only `src/mod/browser.ts` reads it.

## Folders inside the page

The page is moving to four folders. `core` and `ui` have all of their files except `ui/pane.ts`. `rex` still misses `protocol.ts`, `feed.ts`, `stream.ts`, and `history.ts`. `terminal` doesn't exist yet. The files that haven't moved are in `src/web`.

| Folder | Holds | Must not import |
| --- | --- | --- |
| `core` | The state, the events that change it, and what to show | The DOM, xterm.js, zod, or anything from `rex`, `terminal`, or `ui` |
| `rex` | Rex's protocol, the sockets, and the terminal feed | `terminal` or `ui` |
| `terminal` | Everything that uses xterm.js | `rex` or `ui` |
| `ui` | Tabs, pane frames, notices, and shortcuts | `rex` |

`app.ts` stays the entry. It creates the parts, connects them, and runs their effects.

What happens in the page goes around in one direction:

1. Rex or the person causes an event.
2. `core/update.ts` makes the next state from the event.
3. `core/view.ts` says what to show for that state.
4. `ui` draws it.

`app.ts` imports `zod-without-eval.ts` before anything else. The page's security policy blocks `eval`, and zod tries it unless this setting comes before the first schema.

Three rules explain the split:

- `core` gets all of its input as plain data and does no I/O. You can then test it without a browser.
- `rex` converts Rex's types to the types in `core`. A change to Rex's protocol should stop there.
- A read never changes state. Only an event does.

The lint rules in `vite.config.ts` check the imports of `core`, `rex`, and `ui`. They also keep the clock and random numbers out of `core`. Rex calls a tab a window. The page says tab everywhere except in its calls to Rex.

## Agreed file names

These are the names to use when a file moves or splits. A name under "New" joins the files that are already in that folder.

| Folder | Files |
| --- | --- |
| `src/web/core` | `state.ts`, `update.ts`, `view.ts`, `selection.ts`, `layout.ts`, `title.ts`, `session-finder.ts`, `color-scheme.ts`, `coalesce.ts` |
| `src/web/rex` | `protocol.ts`, `from-protocol.ts`, `client.ts`, `commands.ts`, `errors.ts`, `attachment.ts`, `handshake.ts`, `feed.ts`, `stream.ts`, `history.ts`, `input-queue.ts` |
| `src/web/terminal` | `terminal.ts`, `xterm-theme.ts`, `blink.ts`, `prompt.ts`, `replies.ts`, `mouse.ts`, `resize.ts`, `widths.ts`, `probe.ts` |
| `src/web/ui` | `tabs.ts`, `panes.ts`, `pane.ts`, `notice.ts`, `shortcuts.ts`, `page-theme.ts`, `retry.ts`, `dom.ts` |
| `src/web` | `app.ts`, `page-server-client.ts`, `zod-without-eval.ts` |
| `src/server` | New: `routes.ts`, `proxy.ts`, `rex-settings.ts` |

Keep the names `app.ts`, `server.ts`, and `register.ts` for the entries. The build and launch paths depend on them.

## Broken input is normal

- A socket can cut a message at any byte. The stream parser keeps the unfinished part for the next chunk.
- A read of the history can start inside a character. Rex then returns one U+FFFD for each byte that is left of it. `src/web/history.ts` finds the next whole character before it counts bytes. Rex ends each piece at a whole character.
- Node can print a warning before the page server prints its address, and the address can come in pieces. `src/mod/server.ts` reads up to the first full line on stdout. It gives up after 10 seconds, or when that line isn't an address.
- Claude's tools can add prose after their JSON. `src/mod/panes.ts` reads only the JSON part.
- The app can list a tab without a loaded page, for example after an idle session is opened again. It refuses to select such a tab. `src/mod/browser.ts` loads the page first, and selects the tab after that.
- The Rex tab can outlive the mod's note about it, for example when a session restarts or after `/clear`. `src/mod/browser.ts` finds the tab by its `rex.localhost` address. It can't know which folder the tab shows, so it loads the session's current folder.
- The app can leave a tab without a loaded page out of its list, for example after the app itself restarts. The mod can't find such a Rex tab, so `/rex-pane` opens another one.
- More than one Rex tab can be open. The mod uses the one that the running page server serves, or else the one in front.
- Rex can leave out most fields. The schemas in `src/web/api.ts` mark those fields as optional.
- Rex's settings can be missing or unknown. `src/server/appearance.ts` has a default for each one.

Never let an error escape from a socket listener. Nothing above it can catch the error.

After an `await` in the feed, check that the connection is still the current one. Drop the result if it isn't. The lint rule `typescript/no-unnecessary-condition` is off for `src/web/feed.ts`, because it doesn't see that a value can change during an `await`. It reports such a check as pointless.

## Where the code doesn't match yet

Remove an entry when you fix it.

- `src/web/terminal.ts` and `src/web/theme.ts` use the format of Rex's theme messages directly.
- `src/web/pane.ts` builds a pane's frame, opens its data socket, and calls Rex.
- The names of the fields in a `/session` request have separate copies in `src/web/memory.ts` and `src/server/server.ts`. The ID of the `appearance` element has copies in `src/web/index.html`, `src/web/look.ts`, and `src/server/server.ts`.
- `src/web/stream.ts` drops a malformed message and reports nothing.
- `src/server/server.test.ts` starts the real page server, which reads the Rex settings of whoever runs the test.
- No lint rule checks the imports of `terminal`. Add one when it exists. The rule for `rex` still allows `src/web/api.ts`, until that file moves to `src/web/rex/protocol.ts`.
