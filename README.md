# BrowserOS

[Live demo](https://browser-os-flax.vercel.app/)
A browser-based desktop built with React and TypeScript. Files, Notes, Code Editor
and Terminal share one virtual file system; windows and application lifetimes are
managed by a small frontend runtime. Saved text and appearance settings persist
in IndexedDB, with explicit recovery and temporary-workspace options.

The project focuses on the interactions between subsystems: saving with revision
checks, keeping drafts during conflicts, closing windows safely, disposing lazy
editor resources and reading a consistent snapshot for export.

![BrowserOS workspace with Files, Code Editor and Terminal in the light theme](assets/screenshots/workspace-light.png)

[Demo walkthrough](DEMO.md) · [Sample files](examples/demo) · [Capture details](assets/screenshots/README.md)

<details>
<summary>Dark theme and more screenshots</summary>

![BrowserOS workspace in the dark theme](assets/screenshots/workspace-dark.png)

[Light desktop](assets/screenshots/desktop-light.png) ·
[Dark desktop](assets/screenshots/desktop-dark.png) ·
[Getting started](assets/screenshots/about-light.png) ·
[Window overview](assets/screenshots/overview-dark.png) ·
[Saved-data export](assets/screenshots/export-dark.png)

</details>

## Try it locally

Node.js **24.18.0** is pinned in `.nvmrc`.

```bash
npm ci
npm run dev
```

Open the localhost URL printed by Vite. With nvm, run `nvm install` and `nvm use`
first. Browser data belongs to the current origin: changing hostname or port gives
another workspace.

## Implemented features

| Area        | Behavior                                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| Desktop     | Dock, app shortcuts, light/dark/system appearance, clock and workspace refresh                                         |
| Windows     | Move/resize, tiling, overview, recent-window switching, reversible Show Desktop and focus return                       |
| Files       | Browse, create, rename, move, copy and delete; upload UTF-8 text files, download saved copies; open in Notes or Editor |
| Notes       | Explicit Save/Save As, dirty-close protection, conflicts and recovery of deleted documents through Save As             |
| Code Editor | Lazy CodeMirror, JS/TS/JSX/TSX highlighting, up to 20 tabs, find/replace, undo/redo and per-tab selection/history      |
| Terminal    | `pwd`, `ls`, `cd`, `mkdir`, `touch`, `cat`, `echo`, `clear`, `cp`, `mv`, `rm`, `help`; bounded output and history      |
| Settings    | Committed appearance preference, storage-mode information and versioned saved-data JSON export                         |
| Recovery    | Storage retry, temporary mode, isolated app failures and separate recovery drafts for Notes and all Editor tabs        |

Use **Search** in the top bar to find saved files by name, launch applications,
or run available actions from the application focused when search opens. File
results show their paths; use ↑/↓ and Enter to open, or Escape to close. Search
uses metadata only. Changes from another browser tab follow the existing workspace
Refresh and visibility refresh behavior.

Use **Windows** in the top bar to see every open window, including minimized ones.
The overview shows lightweight layout cards without creating extra app instances.
Choose with arrow keys and Enter, or click a card. **Show desktop** hides the visible
window group; **Restore windows** returns that group, its stacking order and focus.
Previously minimized windows stay minimized. Opening or restoring a window starts
a new task and clears the previous group. Shortcuts: **Ctrl+Alt+O** for overview,
**Ctrl+Alt+D** for desktop, **Ctrl+Alt+`** for the most recent other window.
Native dialogs and IME take priority; browser/OS shortcuts may take precedence.

The desktop uses shared SVG app icons, a blue accent, light/dark surfaces and two
layered wallpapers. Files has Home/Workspace locations and an item count; application
toolbars, document controls and Settings share the same visual foundations.

In Files, use **Upload** to bring one UTF-8 `.txt`, `.md`, `.js`, `.ts` or
`.json` file into the current folder (up to 1 MiB, within the workspace quotas).
On a name collision, choose another name or cancel; existing files are preserved.
Select a file and choose **Download → Download file** to save its committed text
on your computer. Unsaved editor changes are excluded. BOM and line endings are
preserved. This exchanges individual text files; restoring workspace JSON backups
is still unavailable.

Notes is the default text-file handler. Files also offers **Open in Code Editor**.
The editor preserves LF/CRLF/CR; mixed line endings require explicit conversion
before editing. Terminal handles its own commands and literal text, without shell
operators, expansion or arbitrary code execution.

Unsaved Notes and Code Editor text is written to separate recovery drafts at
500 ms intervals while editing. The document reports when the latest draft has
committed and offers retry after a storage failure; **Save** still commits the
actual file. After a reload, choose **Review saved drafts**, inspect the draft
alongside its saved source, and use **Save recovered copy…** to create a new file.
Recovery keeps the source file and original draft. Delete an unwanted draft with
explicit confirmation. Drafts from another browser tab may appear; deletion checks
the selected revision to protect newer edits. Saving or finally discarding an open
document clears its own draft; cancelling a window close keeps every tab's draft.

In Settings → **Workspace session**, enable **Continue where I left off** to reopen
apps, saved documents and Editor tabs on the next launch. The setting is off by
default. Session snapshots retain tab order and the active tab, window stacking,
focus, minimized state, sizes and placement; bounds are fitted to the current screen.
Missing files/apps are skipped with a notice. Restore runs only at startup; Refresh
never replaces your open workspace. Unsaved text uses separate recovery drafts.

Session writes are coalesced at 500 ms after committed changes, with a limit of 20
windows and 20 documents per window. A newer snapshot from another browser tab
blocks stale writes. **Save this workspace instead** explicitly chooses this tab;
failed or invalid reads/writes preserve the previous record. Turning restoration
off clears its descriptors without deleting files or drafts. Temporary-mode
snapshots disappear on reload; JSON export excludes session layout. Only the latest
committed snapshot is recoverable; final unload writes are best effort. Undo history,
editor selection, Terminal commands/cwd and Files navigation are not restored.

## A short walkthrough

1. In Files, create `hello.txt`, open it in Notes, enter text and save.
2. In Terminal, run `cat hello.txt` from its initial `/home/user` directory.
3. Open the same file in Code Editor, edit and save; reload and reopen it in Files.
4. In Settings, choose **Prepare export → Download JSON**. The copy contains saved
   text files, folders and the committed theme; unsaved drafts are excluded.

## Architecture

The stack is React, strict TypeScript, Vite, Zustand, IndexedDB and CSS Modules.
Domain rules live in plain TypeScript services. React owns rendering and local
interaction; persistent data goes through repository adapters.

- [Architecture and state ownership](architecture/README.md)
- [Domain services and local React state](architecture/decisions/001-state-ownership.md)
- [Commit semantics and revision conflicts](architecture/decisions/002-persistence.md)
- [Lazy CodeMirror with canonical document sessions](architecture/decisions/003-editor.md)
- [Consistent export and explicit recovery](architecture/decisions/004-export-recovery.md)

## Validation

```bash
npm run check
npx playwright install chromium firefox webkit
npm run test:e2e
npm run test:persistence
npm run test:cross-browser
```

Run these sequentially: preview suites share the build directory and server port.
On Linux, use Playwright's `install --with-deps` to install system libraries too.
See [CONTRIBUTING](CONTRIBUTING.md) for CI, reports and setup details.

The current local feature validation passes 635 unit/integration tests, 135 Chromium
scenarios, four native IndexedDB draft/session repository checks and 82 Firefox/WebKit smoke
scenarios. The separate full persistence suite remains available through
`npm run test:persistence`.
GitHub Actions runs quality and browser jobs. See the [hosted workflow runs](https://github.com/minemaps251-ship-it/browser-os/actions).
Each new commit needs its own successful hosted checks. Playwright WebKit coverage
does not establish full Safari/iOS support.

`npm run test:performance` profiles 1,000 files, ten windows, a roughly 256 KiB
editor document and repeated resource release. It emits timings, browser trace,
GC heap/DOM counts and bundle sizes. This diagnostic workload has no machine-specific
speed thresholds and does not certify the absence of all memory leaks.

## Current limits

- Text-only VFS: 2,000 nodes, 1 MiB per file and 10 MiB total UTF-8 text. Recursive
  folder copy, binary files, trash and workspace restore/reset are not implemented.
- JSON export is bounded to 64 MiB and prepared synchronously. Downloaded copies
  remain unchanged until prepared again; there is no restore/import UI.
- Saved data is origin-local. There is no backend synchronization or account system;
  browser eviction/site-data clearing can remove it. Temporary mode is lost on reload.
- Recovery stores up to 50 drafts, 1 MiB per draft and 10 MiB total UTF-8 text,
  independently of VFS quotas. Only the latest committed draft can be recovered;
  edits since that commit may be lost. Temporary-mode drafts are lost on reload,
  and workspace JSON export excludes drafts.
- Undo history does not survive reload or tab termination. Open saved-document tabs
  are restored only when workspace session restoration is enabled.
  Before-unload protection and final visibility-triggered draft writes are best effort.
- Keyboard, focus, reduced motion, selected contrast and forced-color paths have
  automated checks. Manual VoiceOver, actual 200% browser zoom, OS IME and hardware
  touch validation remain open; no WCAG-compliance claim is made.

## Release work remaining

Finish manual accessibility checks. The [production demo](https://browser-os-flax.vercel.app/)
is published on Vercel; see the [deployment checklist and verification record](DEPLOYMENT.md).
A walkthrough and genuine screenshots are available; a recorded demo video is optional
future work. New commits must pass CI. Task Manager, extra utility apps and advanced window layouts remain optional.

## License

[MIT](LICENSE), copyright (c) 2026 minemaps251-ship-it.
