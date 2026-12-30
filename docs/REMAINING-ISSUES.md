# Remaining issues

These are the known problems in the pane, and how to show each one. They were checked on 2026-12-30 against version 0.1.4, with Rex 1.1.0-preview.4 and xterm.js 6.0.0.

Keep the numbers, because `vite.config.ts` names issues 28 and 32. A missing number was fixed, or was not a bug. Git has the old entries, in `REMAINING-ISSUES.md` at the root of the repository.

To fix one, show the problem first. Then change the smallest amount of code that solves it. Add a test beside the existing ones when the code needs no browser. Remove the entry in the same commit.

## In the pane

### 29. Emoji parts with a color code between them don't join

Rex joins a character to the cell before the cursor. xterm.js forgets the character before a color code. zsh with syntax highlighting colors each part separately, so typed emoji are affected.

To show it, run this command while the pane is open:

```bash
printf '👍\e[31m🏽\e[0m|\n'
```

Rex puts the `|` in the third column, and the pane puts it in the fifth. The two halves of 🇨🇦 do the same.

Expected: the pane joins the parts as Rex does. The rules in `src/web/widths.ts` can't do this alone, because xterm.js doesn't tell them what is in the cell before the cursor.

### 33. A full reset keeps the palette that a program set

At `ESC c`, Rex takes back the colors that a program set with OSC 4. It keeps the foreground, background, and cursor. xterm.js keeps all of them, so an open pane shows the changed palette until it opens again.

To show it, run these commands while the pane is open:

```bash
printf '\e]4;1;#123456\e\\'
printf '\ec'
printf '\e[31mred\e[0m\n'
```

The word is dark blue. After you load the page again, it has the theme's red.

Expected: the reset takes back the palette in the pane too. The pane also writes `ESC c` itself, before each copy of the screen in `src/web/feed.ts`. Those must not take back the palette.

### 34. A color that a program sets while the pane opens can be lost

`readScreen` in `src/web/feed.ts` reads the screen again when output arrives meanwhile, up to five times. It drops the earlier output, because the next copy of the screen has that text. The copy doesn't have the colors, so a color command in the dropped output is lost until the pane opens again.

To show it, write a test in `src/web/feed.test.ts` that uses `during` to send `\u001B]11;#331122\u001B\\` once, while the screen is read. The command is in none of the `writes`.

Expected: the pane sets the color.

### 23. Closed terminals stay in the title map

`readProgram` in `src/web/core/update.ts` adds to `titles`, and nothing removes a title. The map keeps one short entry for each closed terminal until the page is loaded again.

Expected: when a session no longer has a block, its title is removed.

### 3. A missing total reads the whole history

This one was left on purpose. `readHistory` in `src/web/history.ts` reads at most the last 2 MiB, but only when Rex sends `total`. Without it, the function reads everything from the start. The text would still be right.

Rex sent `total` in every state that was checked, also with 5.9 MB of history.

### 4. Every chunk without a marker allocates an object

When `scan` in `src/web/stream.ts` finds no marker, it makes a new `{ kind: "scanning", tail: empty }`. Output of 4 MiB in chunks of 256 bytes makes 16,384 of them. Nobody has measured a slowdown.

Expected: the state without a tail is made once and used again.

### 27. A terminal opens before its pane is on the page

The xterm.js docs say that the element must be visible when `open` is called. `createPane` in `src/web/pane.ts` creates the terminal, and `src/web/ui/panes.ts` adds the pane to the page after that. No effect was found.

## In the bench

### 13. The probe keeps only one key

`src/web/probe.ts` has one slot for a key that waits to appear. A second key before the cursor moves replaces the first. Two keys without a pause between them gave one sample.

The bench waits 60 ms between keys, and it fails when samples are missing. A slow build therefore fails instead of reporting its slowest keys.

Expected: two keys give two samples.

### 24. The bench for a long history stops at the prompt

`openLongHistory` in `bench/run.ts` reports the time until the prompt appears. The history comes later. With 5.9 MB of output, the prompt was there after about 100 ms, and the history after 300 to 400 ms.

Expected: the time includes the history, or the name says that it is the time to the prompt.

## Corrections to xterm.js

`xtermFixes` in `vite.config.ts` changes two functions of xterm.js when the page is built. If their code no longer matches, the build stops and names the issue here.

### 28. A resize mixes up emoji and accents

When a wrapped line wraps again at another width, some characters got the text of others: 👩🏽‍💻 became 👨‍👩‍👧, and an accent moved to another letter. The cause is `copyCellsFrom` in xterm.js 6.0.0 (`src/common/buffer/BufferLine.ts`):

- It copies the text of every combined character to the right of the start, and not only of the cells it was asked to copy.
- When it moves text within a row, it reads some of it after it was overwritten.

xterm.js has fixed this since, but 6.1 is still a beta. Remove the correction when you update to 6.1. A pnpm patch would do the same, but the function is in a line of 136,000 characters, so nobody could review it.

You can only see the problem while a program is running. At a shell prompt, the pane copies the screen from Rex after a resize.

### 32. nvim has wrong colors

nvim sends a color as `38:2:224:226:234`, because the terminal type `xterm-rex` says so. Rex reads the three numbers as red, green, and blue. xterm.js takes the first one for a color space and skips it, so light gray became yellow.

xterm.js follows the standard here and won't change it ([issue 5792](https://github.com/xtermjs/xterm.js/issues/5792)). The correction is in `_extractColor`: with exactly three numbers, none of them is a color space. Keep it after an update to 6.1.

Some incomplete codes, such as `38:2:10:20`, still differ. Rex ignores them, and xterm.js fills in zeros.

## Limits of earlier fixes

These problems are fixed, except for what is listed here. Only 11 and 17 were checked again on 2026-12-30, by reading the code.

- **8, resize.** After the pane gets wider, the text that Python's own prompt leaves above itself differs from Rex.
- **11, messages that can't be read.** An answer without a readable `id` can't be matched to its call, so the call waits until the connection drops.
- **17, failed attach.** The page stays blank behind the notice until a retry works.
- **20, narrow panes.** Under about 100px, "Connecting…" is cut off.
- **25, emoji widths.** 165 of 163,911 characters and sequences have another width than in Rex. 158 of them are emoji with U+FE0E. At the prompt, zsh with syntax highlighting counts ⚠️, ❤️, 1️⃣, and 👍🏽 differently from Rex and the pane, so it misplaces the line while you type them.

## Not bugs

These were checked and do not hold. Don't report them again.

- **A queued reconnect moves the tab while `/rex-pane` starts the server.** Both wait for the same server. `reconnectPage` in `src/mod/browser.ts` then reads the tab again, and moves it only if the address differs.
- **A failed `tabs_select` makes the next `/rex-pane` open another tab.** `findPage` in `src/mod/browser.ts` finds the tab by its address.
- **History pieces copy the growing text once per piece.** `readRest` in `src/web/history.ts` measures only the new piece.
- **A failed first `session.new_window` leaves the page blank.** `attach` in `src/web/app.ts` has already shown the session, so the page offers **New terminal**.
- **A dropped connection during the history read loses the history.** Rex closes the data socket with code 1001 and refuses the resume with 1008. The feed then starts over with a new ticket and reads everything. In three tries, all lines came back. This depends on the refusal: if Rex ever accepts the resume, the history stays missing.
- **A later theme message loses colors from an earlier one.** A theme message holds a whole theme, and Rex uses its built-in color for one that is left out. The pane uses the color from your Rex theme there.
