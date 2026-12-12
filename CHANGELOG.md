# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-05-27

### Changed

- The TUI widget is now compact: a count header plus at most the first three
  open todos; completed items drop out and remain counted in the header.
- The widget disappears entirely once every todo is completed (after the last
  strike-out animation finishes) instead of lingering with a completion note.
- Softer widget wording and glyphs (`●` in progress, `○` pending, `✓` done)
  in place of the `[x]`/`[>]` checklist boxes, with themed dim/muted/accent/success colors.
- Summaries read as plain sentences, e.g. `1/3 done, 1 in progress.`

### Added

- Strike-out animation: when `todo_write` marks an open item completed, the
  widget sweeps a strikethrough across it, holds briefly, then removes it.
- Widget unit tests covering truncation to three items, animation timing, and
  width truncation.

## [0.1.0] - 2026-08-03

### Added

- Session- and branch-aware execution checklists persisted in `todo_write` tool results.
- `todo_read` and `todo_write` agent tools, with input validation and an empty-list clear operation.
- `/todos` command and a TUI checklist widget.
- Package validation, GitHub Actions CI, and release-package smoke coverage.

[0.2.0]: https://github.com/jparr721/pi-todo/releases/tag/v0.2.0
[0.1.0]: https://github.com/jparr721/pi-todo/releases/tag/v0.1.0
