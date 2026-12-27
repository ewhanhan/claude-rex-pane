# Rex pane remaining issues

Handoff for an agent that has not seen the review chat. This file is the source of truth for what to fix, what to leave alone, and how to show each bug.

## Product

`claude-rex-pane` is a Claude desktop plugin that opens a Rex terminal beside the conversation. `src/mod` starts a page server and shows the pane. `src/server` serves the page. `src/web` is the page: an xterm, a feed of Rex bytes, and a control socket. Generated files are not source: `plugin/server.js`, `plugin/hooks/register.js`, `plugin/page/**`, `bench/build/**`, `plugin/.claude-plugin/types/**`.

Repo: `/Users/ehan/dev/claude-rex-pane`.

## What to trust

- Commit under review: `10e50b89d94cd614c63960ce379897496d55ba4e` (`10e50b8`). `git rev-parse HEAD` was that SHA on 2026-12-26. Run it again. If HEAD moved, re-check every claim against the new tree before editing.
- The worktree is dirty and was still changing while this file was written. Line numbers below are from the worktree read on 2026-12-26 about 11:32 America/New_York. Re-read the named function if a line does not match.
- "Still present" means the working tree, not `git show HEAD`. Two bugs are fixed only in the dirty tree. They are listed under "Do not re-file".
- Three review passes produced this list. A first pass found candidates. A second pass tried to falsify them. A third pass, the same morning, rechecked the survivors. This file then re-read the files that had moved and updated the feed and disconnect notes. Do not treat a claim as proven if the cited function no longer matches the replication.

Run `git status` before editing. At the last status, these paths were dirty or new: `bench/builds.ts`, `bench/run.ts`, `plugin/test/rex-pane.test.ts`, `src/mod/browser.ts`, `src/mod/guard.ts`, `src/mod/register.ts`, `src/mod/server.ts`, `src/server/errors.ts`, `src/server/loopback.ts`, `src/server/server.test.ts`, `src/server/server.ts`, `src/server/sessions.ts`, `src/shared/host.ts`, `src/web/api.ts`, `src/web/app.ts`, `src/web/layout.ts`, `src/web/memory.ts`, `src/web/session.test.ts`, `src/web/session.ts`, `src/web/selection.ts`, `src/web/selection.test.ts`.

## Do not re-file

These were checked and do not hold.

1. A queued reconnect does not navigate while toggle is still starting the server. The retry waits for the same `startServer` and then reads the tab. See `reconnectPage` in `src/mod/browser.ts`.
2. A failed `tabs_select` after a same-origin navigate does not make the next toggle open another tab. The next lookup matches the origin already on the tab.
3. History pieces do not copy the growing string once per piece. An eof or empty read returns before the measuring encode. The final piece is not encoded. Building the string with `+` does not keep a per-piece copy of the growing tail.
4. A throw from the opening `session.new_window` does not leave the pane blank. `show` has already rendered, and `isOpening` is cleared before `addTab`. The empty state can show, and New terminal can try again. See `attach` in `src/web/app.ts`.
5. A history read that fails because the control connection dropped is not lost. Rex also closes the data socket, with code 1001. The feed first tries to resume. Rex refuses that with code 1008, so the feed starts over with a new ticket and reads the whole history. The console warning comes from the abandoned read. Checked with real Rex on 2026-12-26. This depends on Rex refusing the resume. If Rex ever accepts it after such a drop, the history stays missing.
6. A later theme message does not lose colors from an earlier one (this was issue 9). A theme message holds a whole theme, and a color that is left out goes back to the built-in one. Rex's description of `set_theme` says so. Checked with real Rex on 2026-12-26: after a theme with only a background, Rex answers with built-in colors for the rest. The pane draws the colors that are left out from your own Rex theme.

These were real on the commit and are already changed in the dirty tree. Do not file them again. Do verify the fix if you touch the same code.

1. Page-server request targets such as `GET ///` and `GET http://[` used to throw from `new URL` with no catch and could exit the process. The worktree uses `URL.canParse` in `readUrl` (`src/server/server.ts`, around line 101) and catches handler errors.
2. Folders that share their last two segments (`/work/foo/bar` and `/other/foo/bar`) used to share the Rex label `Claude · foo/bar` and reopen one session. `src/web/core/session-finder.ts` looks up a remembered session id for the full directory. Do not "fix" the old label path unless that lookup is gone.

## How a fix is done

For each issue below: read the cited function, reproduce the stated input or sequence, change the smallest amount of code that makes that sequence do the right thing, and do not expand into a dropped claim. Prefer a test next to the existing tests when the behavior is pure (`src/web/history.ts`, `src/web/replies.ts`, `src/web/stream.ts`). UI and socket bugs need the sequence in the test name or a comment at the assertion so the next agent can see the input.

---

## 1. History can start mid-character and then skip blob bytes

Fixed on 2026-12-26. Rex ends each piece at a whole character, so only the first read of the tail can start inside one. `readTail` in `src/web/history.ts` counts the U+FFFD characters at the start of that read, moves forward by that many bytes, and reads again. Checked with real Rex. The rest of this entry describes the old code.

Root cause: the tail is a byte window (`total - 2MiB`, `HISTORY_BYTES`), but each piece is decoded to a string and the next offset is `byteLength(data)`, the UTF-8 length of that string. An orphan continuation becomes U+FFFD, which encodes to 3 bytes, so the next read skips two real blob bytes.

Replication, from the falsification pass: content `\u001B[H`, id `1`, total `2097160`, blob byte 8 is `0xA9`, CRLF at bytes 9–10, 64-byte UTF-8 pieces, `ABCD` at bytes 72–75. The second read starts at 74. The retained tail is `aaaCD` instead of `aaaABCD`.

Expected: the next offset advances by the number of blob bytes consumed, not by the encoded length of the replacement character.

## 2. A missing cursor-home or CRLF is sliced from indexOf's -1

Fixed on 2026-12-26. Without the marker, both functions in `src/web/history.ts` keep all of their text. Rex sent the cursor-home in every state that was checked, so only the missing CRLF is likely to happen. The rest of this entry describes the old code.

`stateBeforeText` does `content.slice(0, content.indexOf("\u001B[H") + 3)`. `fromNextLine` does `text.slice(text.indexOf("\r\n") + 2)`. A missing marker makes `indexOf` return `-1`.

Replication: content `ABCDEFGHIJ` with no cursor-home, total `2097212`, tail `HELLO` with no `\r\n`. Result is `ABELLO`. No cursor-home keeps two characters (`3 + -1`). No CRLF drops the first character of the tail (`2 + -1`).

Expected: a missing cursor-home keeps the whole saved state prefix the caller needs, and a missing CRLF does not drop the first character of the tail.

## 3. A missing total reads the whole blob

Left as it is on 2026-12-26. Rex sent `total` every time it sent `id`, in every state that was checked. Without `total`, the page would read more than it needs, but the text would be right.

`start = total - HISTORY_BYTES`. When `total` is 0, `start` is negative, `start <= loaded` is true, and `readFrom(loaded)` continues until `eof` or an empty piece. The 2MiB cap never applies.

Replication: `{ content: "", id: 4 }` and a 2097252-byte blob in 1000000-byte pieces returns all 2097252 bytes, including offset 0.

Expected: a missing `total` still respects the 2MiB window, or refuses to read the blob from offset 0.

## 4. Every marker-free stream chunk allocates a scanner object

Still present. `src/web/stream.ts` `scan`, the `findMarker` miss branch (lines 126–128).

On a miss the parser assigns `state = { kind: "scanning", tail: empty }`. `empty` is one shared zero-length buffer. The object is new every time. A 4MiB stream in 256-byte chunks is `4194304 / 256 = 16384` objects.

Expected: the empty-tail scanning state is reused.

## 5. The local exit line is not in the server transcript

Fixed on 2026-12-26 in `src/web/feed.ts`. Rex sends the exit code again on every attach. The feed now keeps it as state and draws the line below every fresh copy from Rex. Before, the line was lost each time you switched tabs and came back, and when the program ended before you first looked. Checked with real Rex. The rest of this entry describes the old code.

The client builds the line in `receive` (lines 355–361):

```text
\r\n\u001B[2m[process exited with code N]\u001B[0m\r\n
```

That string is never in the server format or history read.

`readScreen` (line 414) assigns `stream.queue = []` before awaiting the snapshot. A banner pushed onto the previous array is dropped. `paint` (line 441) then writes `RESET` plus the server screen.

After `paint` sets `stream.queue = null` (line 443), a later exit is written immediately and sets `stream.changed`. `addHistory` (line 470) sets `changed` back to false, reads server history, and if nothing else arrives calls `screen.replace` with `RESET` plus that history (lines 478–480). The replace does not contain the client line, so a banner written before that replace is erased.

Replication, two windows:

- Same chunk as the first resize, while `paint` is waiting at `ready`: the banner is queued, then `readScreen` replaces the queue, and the snapshot has no exit line.
- Exit arrives while `queue === null` during `addHistory`, before `changed` is observed: the line is painted, then the quiet history replace clears it.

Expected: the exit line survives the screen snapshot and the history replace, or it is not drawn until it can be kept.

## 6. A short 0x81 welcome throws and leaves the feed connecting

Fixed on 2026-12-26. `readWelcome` in `src/web/rex/handshake.ts` checks the length. If the first binary message isn't a whole welcome, the feed closes the socket and starts over with a new ticket. A text message is still ignored, so the feed keeps waiting. The rest of this entry describes the old code.

`WELCOME` is `0x81`. `NONCE_AT` is 24.

If the first byte is `0x81`, the code calls `getBigUint64(24)` with no length check. `Uint8Array.of(0x81)`, or any 1–31 byte frame starting with `0x81`, throws `RangeError`. The `onMessage` path does not catch it. `rejected` stays false. The socket stays open. `enter` never runs, so the feed stays `connecting`. A 32-byte frame continues into `live`.

Expected: a short welcome is rejected or ignored, and the feed retries or surfaces the failure. It does not throw out of the socket listener.

## 7. A failed terminal write drops the failed chunk and keys typed during the send

Fixed on 2026-12-26, but not as the last line asks. The code moved to `src/web/rex/input-queue.ts`. Keys typed while the page can't send are kept, and are sent once the page is attached again. A chunk that failed is not sent again, because Rex may already have received it. The keys typed behind it are discarded and a notice says so, because the command could otherwise run with a piece missing. The rest of this entry describes the old code.

`flush` copies `buffered` and sets `buffered = ""` before `await send`. Keys typed during the await append to `buffered`. The `catch` sets `buffered = ""` again. The failed chunk is not put back, and the keys typed during the await are erased. Type `a`, then `b` before `com.superlogical.terminal.write` settles. If that call rejects, neither byte is sent.

Expected: the failed chunk is retried, and bytes appended during the await are kept.

## 8. A resize is applied before queued output bytes are parsed

Fixed on 2026-12-26 in `src/web/resize.ts` and `src/web/terminal.ts`. Three things were wrong:

- By default, xterm.js cuts off the cursor's line when the terminal gets narrower. Rex wraps it. `reflowCursorLine: true` makes the pane do the same.
- With that option, xterm.js still leaves the cursor in its old column, so the next text landed in the wrong place. Its maintainers leave this to the program that uses it ([xterm.js issue 5295](https://github.com/xtermjs/xterm.js/issues/5295)). `createResize` moves the cursor along with its text, like tmux does.
- A resize now waits for the output before it, and output after it waits until the cursor has moved. xterm.js 6.1, a beta as of 2026-12-26, also empties its queue before a resize.

Checked with real Rex, and with 6000 random series of resizes: 4354 of them ended with damaged text before the fix, and none after it. The text that Python's own prompt leaves above itself after widening still differs from Rex, as it did before. The rest of this entry describes the old code.

`src/web/terminal.ts` `resize` (line 207) calls `xterm.resize` immediately. `write` (line 213) only queues. `src/web/feed.ts` `receive` (lines 350–352) calls `screen.resize` in the same turn the parser emits the resize.

One socket chunk can emit output, then a resize frame, then more output, in one synchronous parser pass (`src/web/stream.ts` `scan` emits bytes before the marker, then the frame handler runs). The earlier bytes are parsed at the new width, so wrapping and cursor placement from the old size land in the wrong cells.

`receive` also sets `stream.changed = true` on resize. That does not order the xterm write behind the resize.

Expected: bytes emitted before the resize are parsed at the old size.

## 10. A question mark consumes a whole OSC color command

Fixed on 2026-12-26, and again on 2026-12-27 in a better way. xterm.js now handles every color command. It also answers the question, but `onTyped` in `src/web/replies.ts` passes on only what the person typed. Before, the pane blocked the whole command. Checked with real Rex: all four mixes of OSC 4 and OSC 10 set the same colors as in Rex, and each question got one answer while keys were typed. The rest of this entry describes the old code.

`src/web/replies.ts` line 20. `silenceReplies` is registered after the terminal is constructed (`src/web/terminal.ts` line 119), so its handler runs first.

```ts
parser.registerOscHandler(command, (data) => data.split(";").includes("?"));
```

Commands are OSC 4, 10, 11, and 12. Returning true ends xterm's handler chain.

Replication: `ESC ] 10 ; #abcdef ; ? ST`. The payload is `#abcdef;?`. The unsilenced terminal would SET foreground `#abcdef` and REPORT background. With `silenceReplies`, neither happens. An OSC 4 set that shares a command with `?` is dropped the same way.

Expected: a `?` segment suppresses only the query reply. Color sets in the same command still apply.

## 11. A bad Rex control frame throws or leaves the call hanging

Fixed on 2026-12-26. `controlFrame` in `src/web/api.ts` never throws. A message that can't be read is skipped with a console warning. A response that can't be read rejects its own call at once with the code `unreadable`. That covers a malformed `error` and a payload that doesn't match its schema. A response with no readable `id` can't be matched, so its call still waits until the connection drops. The rest of this entry describes the old code.

The message listener calls `receive` with no try.

`JSON.parse(text)` throws `SyntaxError` on a non-JSON text frame, out of the socket listener.

A JSON frame that fails `controlMessage` returns at line 82 before `waiting.delete`. The response schema (`src/web/api.ts` line 253) requires `error.message`. This frame fails the schema:

```json
{ "type": "response", "id": "1", "error": { "code": "nope" } }
```

The matching `call` stays in `waiting` until `close` (lines 119–124) rejects every pending call.

Expected: a non-JSON frame is ignored or failed without escaping the listener. A response that fails the schema rejects the matching call now.

## 12. Copy-on-select misses a mouseup in the pane margin

Fixed on 2026-12-26. In `src/web/terminal.ts`, a `mousedown` in the pane waits for the next `mouseup` anywhere in the page, and then copies that pane's selection. This also fixes a drag from one split pane into another, which used to copy the other pane's old selection. Only the primary button does this. The system menu can swallow the release of a right-click, and the next click elsewhere would then copy old text. The same `mousedown` also marks the moves and the release as the person's input until the button is up, so an app that uses the mouse gets them from outside the text too. The rest of this entry describes the old code.

`mouseup` on the pane body only. `src/web/styles.css` `.pane-body` has `margin: 8px 9px` (around line 235). That margin is outside the node's box, so a release there targets `.pane` and does not reach the listener. xterm ends the drag on `document` `mouseup` and does not clear the selection. Nothing else calls `clipboard.writeText`.

`src/web/core/selection.ts` holds tab, focus, and zoom state. It does not attach a copy listener.

Expected: a drag that ends in the pane margin still copies the selection.

## 13. The probe keeps one keydown

Still present. `src/web/probe.ts` lines 66–95. `keydown` assigns the single `probe.waiting` slot. A second keydown before `cursorX` changes replaces `at` and `column`. The render that sees a new `cursorX` pushes one latency from the later `timeStamp` and clears the slot.

Expected: two keys before the cursor moves record two samples, or the first key is not overwritten.

## 14. A bad page-server greeting leaks the child

Fixed on 2026-12-26 in `src/mod/server.ts`. Any failure before a valid address now closes the child, and the wait for its exit starts only after that. `greetingSchema` checks that the address is a URL. The rest of this entry describes the old code.

`process.close` runs only when the first read is not stdout text (lines 80–85). After that guard:

- Non-JSON stdout throws at `JSON.parse` (line 88) before `process.close`. The child keeps running.
- `{"url":"not-a-url"}` parses, `reportExitUnlessUnloaded` starts (line 103), then `new URL` throws (line 105). The child was not closed. A later exit runs `onExit`, which sets `pane.server` to null (`src/mod/register.ts`, the `startServer` callback).

Expected: any failure before a valid origin closes the child, and the exit watcher is not armed until the URL is valid.

## 15. A non-stdout first read replaces the child's error

Fixed on 2026-12-26 in `src/mod/server.ts`. The mod reads until the first full line on stdout, so a warning on stderr no longer stops the start, and the address can come in pieces. If the start fails, the error shows what the page server printed. The mod gives up after 10 seconds, because a page server that waits for a debugger never prints its address. The rest of this entry describes the old code.

Any first piece that is not stdout text, including stderr and a warning written before the greeting, closes the child and throws the fixed string `The page server did not start. Run `pnpm build` in the mod's folder.` The piece's text is never the error.

Expected: the child's own text is the error when it wrote one. Startup keeps reading until the greeting or the process exits, instead of treating the first non-stdout chunk as fatal.

## 16. A failed session lookup is an unhandled rejection

Fixed on 2026-12-26. `release` in `src/web/core/session-finder.ts` uses `Promise.allSettled`. The rest of this entry describes the old code.

`release` awaits the in-flight lookup in `try/finally` and does not catch. `void release(finding)` is a second consumer. The caller can catch `finding`. The floating `release` promise still rejects if `session.list` or `session.create` rejects.

Expected: `release` catches the lookup failure. Clearing `finding` in `finally` stays.

## 17. A throw before the first attach leaves the pane blank

Fixed on 2026-12-26 with a retry. `src/web/rex/attachment.ts` tries again, at most 4 seconds apart, until the attach works. The page shows the error as a notice. It stays blank behind the notice until then, because the empty state still doesn't show. The rest of this entry describes the old code.

`isOpening` starts true (line 181). `ui.empty.hidden` is `window !== undefined || isOpening` (line 444). `connect` (line 523) awaits `findSession` and `session.attach` before `show`. A throw there never calls `render`, never clears `isOpening`, and `inSession` (line 183) does nothing without a view. `onWelcome` does not schedule another `connect` unless the socket welcomes again.

This is not the opening `addTab` / `session.new_window` throw. That runs only after `isOpening` is set false (lines 536–540). Do not file that path.

Expected: a failure before `show` renders the empty state and leaves a way to retry.

## 18. Split, new tab, and close are dropped while Rex is disconnected

Fixed on 2026-12-26, with the second choice in the last line. `src/web/core/view.ts` says when the page is connected, and `src/web/ui` disables these buttons while it isn't. The split shortcuts show a notice instead, and so does an action that loses the connection before Rex answers. The page never saves an action for later, because it could surprise the person. The rest of this entry describes the old code.

`src/web/rex.ts` `call` (lines 139–141) throws `RexError` code `disconnected` before sending when `welcomed` is false. `report` (`src/web/app.ts` lines 135–138) ignores that code. Nothing stores the RPC. The next welcome only runs `connect`. The status text changes. The buttons stay enabled.

Actions that still go through `call`:

- Split: `split` → `inSession` → `session.new_split` (around line 201).
- New tab: `newTerminal` / `addTab` → `session.new_window` (around line 510). Tab close uses `session.close_window` (around line 277).
- Close pane: `runPaneAction` `closePane` → `block.close` (around line 326).

Zoom and focus do not call Rex. `toggleZoom` (line 230) and pane `onFocus` (line 365) update `selection` and render locally. Do not file them as dropped RPCs.

Expected: split, new tab, and close during a disconnect are retried on the next welcome, or the buttons are inert and the user is told. Zoom and focus can stay local.

## 19. The status badge covers Close, Zoom, and Split

Fixed on 2026-12-26. In `src/web/styles.css`, `.pane-status` sits at the left edge of the header buttons, through CSS anchor positioning. A pane without a header keeps the badge in its corner. The badge takes no clicks. The rest of this entry describes the old code.

`src/web/styles.css` `.pane-status` lines 250–258. The badge is a later sibling in `src/web/index.html` (the status element after the header actions). `top: 4px; right: 8px; z-index: 10`. The header's right padding is 8px. The header does not put the buttons above that z-index. There is no `pointer-events: none`.

"Connecting…" is about 92px wide and covers Close, Zoom, and Split. "Closed" is about 54px wide and covers Close, Zoom, and the trailing edge of Split. Those clicks hit the badge.

Expected: the badge does not take hits meant for the header buttons.

## 20. A pane under 168px clips Close and Zoom

Fixed on 2026-12-26 in `src/web/styles.css`. Each pane is a size container, and the header drops what it can spare as the pane gets narrower:

- Under 168px, the icon.
- Under 146px, the two split buttons. They have shortcuts.
- Under 98px, the New tab button. It has no shortcut.
- Under 74px, the padding.

Close and Zoom stay whole down to 50px. The widths in the CSS are 2px smaller because they leave out the border. Under 222px, the status badge moves below the header, because the buttons leave no room for it. In a pane under about 100px, "Connecting…" is still cut off.

The rest of this entry describes the old code.

`.pane` is `overflow: hidden` (line 167). `.pane-header` does not wrap. `.pane-title` can shrink to 0 (`min-width: 0`, `flex: 1`). `button` has `min-width: 24px` (line 43).

Minimum row, measured from the current CSS: 16px icon + two 6px gaps + five 24px buttons + 18px padding (10px left, 8px right) + 2px border = 168px. Below that, Close and Zoom are clipped and not clickable.

Expected: the trailing controls stay reachable, by shrinking, scrolling, or overlaying, without clipping the close and zoom buttons.

## 21. Bar and underline cursors never blink

Fixed on 2026-12-26 in `src/web/styles.css`. The hidden phase now clears what each cursor shape draws, and the letter under a bar or an underline keeps its colors. To see it, turn off Rex's setting that forces one cursor style, or choose a bar or an underline there.

The rest of this entry describes the old code.

`.xterm-cursor.xterm-cursor-blink` has `animation: none !important`, which stops xterm's blink. `.cursor-hidden` only sets `background-color: transparent` and `color: inherit`. xterm draws the bar with `box-shadow` and the underline with `border-bottom` on that same element. Those paints stay visible through both blink phases.

Expected: bar and underline cursors blink, or the hidden phase clears the paint those styles use.

## 22. Every applied session view renders all panes twice

Fixed on 2026-12-26. In `src/web/app.ts`, `lookUpPrograms` draws again only for a program that it reads. The rest of this entry describes the old code.

`src/web/app.ts` `show` (line 497) calls `render`. `lookUpPrograms` (line 486) calls `render` again after `Promise.allSettled`, including when `unknown` is empty and no title was fetched.

Expected: the second render runs only when a title changed.

## 23. Closed terminals stay in the title map

Still present. `readProgram` in `src/web/core/update.ts` adds to `titles`, and nothing removes a title from it.

Expected: a block id that is gone is removed from `titles`.

## 24. The long-history bench reports time-to-prompt

Still present. `bench/run.ts` `openLongHistory` (lines 165–171) returns `drawn` from `open`, then sleeps `2 * SETTLE_MS`, then `checkText`. `open` resolves when `rexProbe.drawn` is set (`bench/run.ts` around line 71).

`src/web/probe.ts` sets `drawn` when the last lines match a prompt (the `PROMPT` test, around line 82). `src/web/feed.ts` `preview` (line 409) and `paint` (line 441) write the live screen before `addHistory` (line 461) reads and replaces scrollback.

A passing run reports time-to-prompt. The history read and the scrollback write are outside the sample. The 5000-line check can still pass after the sleep.

Expected: the sample includes the history load, or the metric is named time-to-prompt.

## 25. Some emoji take a different width than in Rex

Fixed on 2026-12-26 in `src/web/widths.ts`. `@xterm/addon-unicode11` measured single code points, and Rex measures whole characters. The page now has its own rules, checked against Rex's answer for 163,911 characters and sequences:

| Widths from                                 | Different from Rex |
| ------------------------------------------- | ------------------ |
| `@xterm/addon-unicode11`, used before       | 2,566              |
| `@xterm/addon-unicode-graphemes` 0.4.0      | 1,690              |
| `@xterm/addon-unicode-graphemes` 0.5.0 beta | 990                |
| `src/web/widths.ts`                         | 165                |

158 of the 165 are emoji with U+FE0E, which asks for the plain text form. Rex makes them one column wide. xterm.js can't make a character narrower after it is printed.

The official addon also gives Hindi, Thai, and invisible characters another width than Rex does.

Two things got worse:

- zsh with syntax highlighting counts ⚠️, ❤️, and 1️⃣ as one column, and 👍🏽 as four. Rex counts two, so it misplaces the line while you type them at the prompt. The pane used to agree with zsh there. It now shows what Rex shows.
- Printing 20 MB of plain words takes xterm.js about 25 ms longer, on top of 225 ms. Colored output and Chinese take as long as before.

## 26. An old-style mouse report past column 95 has an extra byte

Fixed on 2026-12-27. `src/web/mouse.ts` reads the report of xterm.js back into a click, a move, or a turn of the wheel, and the pane sends it to Rex with `block.event`. Rex then writes the report for the program. The usual way is to send the bytes as they are, but Rex's `write` takes only text. Checked with real Rex in the modes 1000 and 1003: clicks, drags, the wheel, and modifier keys have one byte for each number, and they stay in order with typed keys.

The rest of this entry describes the old code. Found on 2026-12-26 with real Rex. `onInput` in `src/web/terminal.ts` handles `onBinary` like `onData`. The xterm.js encoding guide says that `onBinary` has one byte in each character. Rex gets the text as UTF-8, so a byte above 127 becomes two.

Replication: a program turns on mouse mode 1000 without mode 1006, and you click column 120. It reads `c2 98` instead of `98`. Programs that use mode 1006 aren't affected.

## 27. A terminal opens before its pane is on the page

Found on 2026-12-26 in the xterm.js docs, which say that the element must be visible when `open` is called. `createPane` in `src/web/pane.ts` creates the terminal, and `src/web/ui/panes.ts` adds the pane to the page after that. No effect was found: the character widths are right in the end.

## 28. A resize mixes up emoji and accents

Fixed on 2026-12-26 in `vite.config.ts`. When a wrapped line wraps again at another width, some characters got the text of others: 👩🏽‍💻 became 👨‍👩‍👧, and an accent moved to another letter. The cause is `copyCellsFrom` in xterm.js 6.0.0 (`src/common/buffer/BufferLine.ts`, lines 501-508):

- It copies the text of every combined character to the right of the start, and not only of the cells it was asked to copy.
- When it moves text within a row, it reads some of it after it was overwritten.

xterm.js has fixed this since, but 6.1 is still a beta. `xtermFixes` corrects the function when the page is built. If the code in xterm.js no longer matches, the build stops. Remove the fix when you update to 6.1. A pnpm patch would do the same, but the function is in a line of 136,000 characters, so nobody could review it.

You could only see it while a program was running. At a shell prompt, the pane copies the screen from Rex after a resize. In random series of four resizes, with one special character in ten, 133 of 2,000 ended with wrong text before the fix, and none after it.

## 29. Emoji parts with a color code between them don't join

Found on 2026-12-26 with real Rex. Rex joins a character to the cell before the cursor. xterm.js forgets the character before a color code.

Replication: type 🇨🇦 or 👍🏽 in zsh with syntax highlighting, which colors each part separately. The pane shows the parts side by side, and Rex shows one emoji. The line is misplaced in both, because zsh counts four columns and Rex counts two.

Expected: the pane joins them as Rex does. The width rules can't do this alone, because xterm.js doesn't tell them what is in the cell before the cursor.

## 30. Colors that a program set are lost when the pane opens again

Found on 2026-12-26 with real Rex. A program can change the terminal's colors with OSC 4, 10, 11, and 12. The pane follows these while it is open. When you open it again, it shows the normal theme, but Rex still has the changed colors.

Replication: run `printf '\e]11;#331122\e\\'`, then reload the page. The background goes back to the theme's color. A program that asks Rex for the background still gets `3333/1111/2222`.

Expected: the pane shows the colors that Rex has. Rex offers only a part of them. `format` with `extra_palette` returns the 256 colors of OSC 4, but not the foreground, background, and cursor. The theme message holds the theme without the changes. The 256 commands would also be sent with every copy of the screen, and xterm.js redraws its styles for each one. Measure that first.

## 31. Programs don't learn about hover and focus

Fixed on 2026-12-27 in `src/web/replies.ts`, `src/web/terminal.ts`, and `src/web/pane.ts`. The pane sent data from xterm.js only within 100 ms of a key, a click, or a scroll. This kept the answers of xterm.js out, but it also dropped other input:

- A program that asks for every mouse move (mode 1003) got none without a pressed button: 0 of 20 in a test.
- A program that asks for focus changes (mode 1004) never learned that the pane lost the focus, and learned that it got it only after a click. It also got false reports when the page opened or when the program turned the mode on, because xterm.js answers that at once.

`onTyped` now uses the event `onUserInput` inside xterm.js, which fires only for what the person does. xterm.js issue 6376 asks for a public way. The pane tells Rex about the focus with `block.event`. Rex remembers the state and sends a report only when it changes.

## 32. nvim has wrong colors

Fixed on 2026-12-27 in `vite.config.ts`. nvim sends a color as `38:2:224:226:234`, because the terminal type `xterm-rex` says so. Rex reads the three numbers as red, green, and blue. xterm.js takes the first one for a color space and skips it, so light gray became yellow (`226, 234, 0`). The form with semicolons and the form with an empty color space (`38:2::224:226:234`) were right.

xterm.js follows the standard here and won't change it (issue 5792). `xtermFixes` corrects the condition in `_extractColor` when the page is built: with exactly three numbers, none of them is a color space. Unlike the fix for issue 28, this one stays after an update to 6.1.

Checked with real Rex: all 731 characters of a file in nvim had a wrong color before. After the fix, all of them match Rex except the one under the cursor, which has the color of the cursor. Some incomplete codes, such as `38:2:10:20`, still differ. Rex ignores them, and xterm.js fills in zeros.

---

## Order if you fix more than one

History issues 1–3 are one function.

Do not revert the dirty-tree fixes in "Do not re-file" while fixing the page server or session lookup.
