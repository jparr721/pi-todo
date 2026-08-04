# pi-todo

`pi-todo` gives Pi a session-persistent execution checklist.

It registers `todo_read` and `todo_write` tools for the agent and a `/todos` command for you. In Pi's interactive TUI, active todos appear in a widget above the editor.

## Requirements and installation

- Node.js 22.19.0 or newer.
- A Pi release with package, extension, custom-tool, widget, command, session-tree, and session-lifecycle APIs. This release is validated against `@earendil-works/pi-coding-agent` 0.83.0.

Pi packages execute code with the same system access as Pi. Review this repository, especially [`src/index.ts`](src/index.ts), before installing it.

Install the pinned v0.1.0 tag:

```bash
pi install git:github.com/jparr721/pi-todo@v0.1.0
```

Pinned Git packages are not advanced by `pi update --extensions`. To update, inspect the new tag or commit and install that explicit ref:

```bash
pi install git:github.com/jparr721/pi-todo@NEW_TAG_OR_COMMIT
```

Remove the configured package with:

```bash
pi remove git:github.com/jparr721/pi-todo@v0.1.0
```

`pi uninstall` is an alias for `pi remove`.

## Usage

Restart Pi after installing the package. The agent can use these tools:

- **`todo_read`** — reads the current checklist.
- **`todo_write`** — replaces the entire checklist with zero to 20 ordered items. Each item has `content` (1–500 characters) and a `pending`, `in_progress`, or `completed` status.

For multi-step work, maintain exactly one `in_progress` item, preserve still-relevant work, and mark items completed as the work finishes. Use `/todos` to display the current checklist and redraw the TUI widget.

Checklist state is stored in `todo_write` tool-result details in the Pi session, so it survives reloads and follows the current session branch when using `/tree`. It does not create files in your project. Writing an empty list clears the checklist.

## Compatibility

This package owns the `todo_read`, `todo_write`, and `/todos` names. Do not load another extension that registers the same names unless you intentionally want Pi's duplicate-resource behavior.

The widget is TUI-only. The tools and command remain available in other Pi modes, with UI operations becoming no-ops where Pi does not expose a TUI.

## Development

```bash
npm ci
npm run check
npm run pack:check
npm test
```

The package smoke test packs the release, installs it with Pi and its peers in a temporary npm project, then uses Pi's extension discovery to verify the command and both tools load without a model call.

## License

MIT
