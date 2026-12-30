# Rex pane

A mod that opens your [Rex](https://www.superlogical.com/rex/) terminal beside the conversation in the Claude desktop app.

Type `/rex-pane` to open Rex, and type it again to close it. Each folder that you open in Claude gets its own Rex session. Closing the pane doesn't end the session, so your programs keep running in Rex.

The pane uses the theme, font, and cursor from your Rex settings. It keeps its own current tab and zoom, so switching or zooming here doesn't move your Rex windows.

## What you need

- A Mac with [Rex](https://www.superlogical.com/rex/docs/installation) installed and running
- The Claude desktop app, with Claude Code 2.1.357 or newer
- [Node](https://nodejs.org) 22 or newer

Tested with Rex 1.1.0-preview.4 and Claude Code 2.1.357 and 2.1.358. The pane talks to Rex the way Rex's own app does, and Rex doesn't document that connection. A Rex update can break the pane until the mod is updated too.

## Status and help

This is an early release (0.x), made and maintained by one person. For questions and bugs, [open an issue](https://github.com/ewhanhan/claude-rex-pane/issues).

## Install

1. Run this command in a terminal. If your Mac has no `claude` command, [install Claude Code](https://code.claude.com/docs/en/setup) first.

   ```bash
   claude plugin install rex-pane --marketplace ewhanhan/claude-rex-pane
   ```

2. Start a new session in the Code tab of the Claude desktop app.
3. Type `/rex-pane`.

To get a newer version, run this command, then start a new session:

```bash
claude plugin update rex-pane@ewhanhan
```

To remove the mod:

```bash
claude plugin uninstall rex-pane@ewhanhan
```

## Shortcuts

These work while the pane has the keyboard:

| Shortcut  | Action                                |
| --------- | ------------------------------------- |
| ⌘D        | Split right                           |
| ⇧⌘D       | Split down                            |
| ⌘] and ⌘[ | Go to the next or previous pane       |
| ⇧⌘↩       | Zoom the pane, or make it small again |

## What it runs on your Mac

- `/rex-pane` starts a small server that only your Mac can reach. Its address contains a random secret, and it connects the pane to Rex.
- The mod doesn't connect to the internet.
- Claude's Browser tools can't read the Rex pane or type into it. The mod blocks them. Claude's other tools, such as Bash, work as before.
- The mod saves the ID of each folder's Rex session, so that it can open the same session again.

## If something goes wrong

| Message | What to do |
| --- | --- |
| Rex isn't running | Select **Open Rex** under the message. If nothing happens, open the Rex app yourself, then type `/rex-pane` again. |
| Node 22 or newer was not found | Install [Node](https://nodejs.org), then type `/rex-pane` again. |
| Couldn’t reconnect | Type `/rex-pane` again. If it still fails, the new message says why. |
| /rex-pane works only in the Claude desktop app | Open the session in the Code tab of the Claude desktop app. |
| The page server did not start | The rest of the message says why. If it doesn't help, [open an issue](https://github.com/ewhanhan/claude-rex-pane/issues). |

## Development

You need Node 22.18 or newer, [pnpm](https://pnpm.io), and the `claude` command.

```bash
pnpm install
pnpm run types
pnpm run build
pnpm run check
pnpm run test
```

`pnpm run types` downloads the types of the mod API for your version of Claude Code. Run it again after you update Claude Code.

[docs/ARCHITECTURE.md](https://github.com/ewhanhan/claude-rex-pane/blob/main/docs/ARCHITECTURE.md) says what each part does.

### Release a version

1. Raise `version` in `plugin/.claude-plugin/plugin.json`, and commit it. People get an update only when this number changes.
2. Tag the commit with the same number, and push both:

   ```bash
   git tag -m "Release 0.1.1" v0.1.1
   git push origin main v0.1.1
   ```

GitHub Actions then builds the mod, tests it, and puts it on the `release` branch. People install from that branch, because `main` doesn't contain the built files.

## License

MIT. See [LICENSE](LICENSE). The licenses of the libraries in the pane are in `page/licenses.md` of the installed mod.

Rex is made by Superlogical, and Claude by Anthropic. Neither company made or endorses this mod.
