# Rex pane

A mod for the Claude desktop app that opens your [Rex](https://www.superlogical.com/rex/) terminal beside the conversation.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ewhanhan/claude-rex-pane/main/.github/images/pane-dark.png">
  <img alt="A conversation with Claude on the left, and Rex on the right with two terminals. The top one shows three passed tests, and the bottom one runs a dev server. Typing /rex-pane opens Rex, and typing it again closes it." src="https://raw.githubusercontent.com/ewhanhan/claude-rex-pane/main/.github/images/pane-light.png">
</picture>

## Install

You need:

- A Mac with [Rex](https://www.superlogical.com/rex/docs/installation) installed and running
- The Claude desktop app, with [Claude Code](https://code.claude.com/docs/en/setup) 2.1.357 or newer
- [Node](https://nodejs.org) 22 or newer

Run this command in a terminal, then start a new session in the Code tab of the desktop app:

```bash
claude plugin install rex-pane --marketplace ewhanhan/claude-rex-pane
```

To update the mod, run `claude plugin update rex-pane@ewhanhan`. To remove it, run the same command with `uninstall` instead of `update`.

## Use

Type `/rex-pane` to open Rex, and type it again to close it. Your programs keep running in Rex while the pane is closed.

Each folder that you open in Claude gets its own Rex session. The pane uses the theme, font, and cursor from your Rex settings. It keeps its own current tab and zoom, so your Rex windows don't move.

These shortcuts work while the pane has the keyboard:

| Shortcut  | Action                                |
| --------- | ------------------------------------- |
| ⌘D        | Split right                           |
| ⇧⌘D       | Split down                            |
| ⌘] and ⌘[ | Go to the next or previous pane       |
| ⇧⌘↩       | Zoom the pane, or make it small again |

## Privacy

The mod doesn't connect to the internet. `/rex-pane` starts a small server that only your Mac can reach, and its address contains a random secret. The server connects the pane to Rex.

Claude's Browser tools can't read the Rex pane or type into it, because the mod blocks them. Claude's other tools, such as Bash, work as before.

The mod saves the ID of each folder's Rex session on your Mac, so that it can open the same session again.

## If something goes wrong

| Message | What to do |
| --- | --- |
| Rex isn't running | Select **Open Rex** under the message. If nothing happens, open the Rex app yourself, then type `/rex-pane` again. |
| Node 22 or newer was not found | Install [Node](https://nodejs.org), then type `/rex-pane` again. |
| Couldn’t reconnect | Type `/rex-pane` again. If it still fails, the new message says why. |
| /rex-pane works only in the Claude desktop app | Open the session in the Code tab of the Claude desktop app. |
| The page server did not start | The rest of the message says why. |

A Rex update can break the pane until the mod is updated too, because Rex doesn't document the connection that the pane uses. The mod is tested with Rex 1.1.0-preview.4 and Claude Code 2.1.357 and 2.1.358.

For anything else, [open an issue](https://github.com/ewhanhan/claude-rex-pane/issues).

## Contribute

See [CONTRIBUTING.md](https://github.com/ewhanhan/claude-rex-pane/blob/main/CONTRIBUTING.md).

## License

[MIT](LICENSE). The licenses of the libraries in the pane are in `page/licenses.md` of the installed mod.

Rex is made by Superlogical, and Claude by Anthropic. Neither company made or endorses this mod.
