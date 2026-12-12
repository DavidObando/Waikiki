# Moving Waikiki's desktop UI from Avalonia to Goo

Waikiki's window moves from Avalonia 11.2.7 to [Goo](https://github.com/obselate/goo) 0.33.1 / Goo.Widgets 0.24.0. It takes the "Deck" design system of the sibling app Maui (see Maui's `docs/GOO_SPIKE.md` §4.3). Maui went through the same move first and is the reference implementation.

**Status:** done on branch `goo-migration`. All 50 rows below are implemented; none were dropped. Rows that changed on purpose say so in the Goo column. Avalonia is gone from the repo, and the G# SDK is now 0.5.812, the version Maui uses (0.5.26 could not compile Maui's `SweepBar` generic `Cell[T]`).

**Supported platforms after the move:** macOS 14+ on Apple silicon, Windows x64, and Linux x64 on Wayland. Goo does not run on Intel Macs, on Linux arm64, or under X11/XWayland.

## Parity checklist (Avalonia inventory)

This list was taken from `src/Waikiki.App` on `main` before anything was removed: `App.axaml(.gs)`, `MainWindow.axaml(.gs)`, `Program.gs` and `ViewModels/*`. "Goo" says where each item lives now.

### Entry point and command line

| # | Avalonia behaviour | Goo |
|---|---|---|
| 1 | Executable is `Waikiki` (`Waikiki.exe`), project `src/Waikiki.App` | Same name and project |
| 2 | `--smoke-test`: loads settings and picks the token store in a throwaway directory, prints `store: …`, exits 0 (no UI, no display needed) | Same, and it still runs before any UI code |
| 3 | A first argument that does not start with `--` is opened at startup: a folder as music, otherwise as an audiobook | Same (`MainViewModel.StartupPath`) |
| 4 | `WAIKIKI_DATA_DIR` overrides the data folder | Same |
| 5 | `WAIKIKI_YOTO_CLIENT_ID` overrides the built-in Yoto client ID (below a Settings value) | Same (unchanged Core logic) |
| 6 | Culture is invariant for the UI thread | Same |

### Window and app chrome

| # | Avalonia behaviour | Goo |
|---|---|---|
| 7 | Window title "Waikiki", app icon, 980×720, minimum 720×520 | Title "Waikiki", 1040×720, minimum 760×560. The minimum grew a little so the dock and header fit without clipping |
| 8 | macOS app menu shows "Waikiki" (not "Avalonia Application") | `Application.Configure("Waikiki", …)` |
| 9 | macOS app menu item **About Waikiki** opens an About window: name, tagline, version (without the git hash), copyright, "Not affiliated with Yoto." | **About** button in the header opens an in-window About dialog with the same content, on every platform. Goo has no native menu on Wayland, so the in-window dialog is the main route |
| 10 | Light/dark follows the OS (Fluent theme, `RequestedThemeVariant=Default`) | Deck (dark) and Daylight (light), plus high-contrast variants of both. The default is "system", which follows the OS. The choice is saved in `settings.json` (`theme`) |
| 11 | — | High contrast follows the OS live. Reduced motion turns off transitions and the progress sweep |

### Header

| # | Avalonia behaviour | Goo |
|---|---|---|
| 12 | Wordmark "Waikiki" and the tagline "Turn audiobooks and music into Yoto cards" | Wordmark "WAIKIKI" and the same tagline |
| 13 | Account text "Signed in to Yoto" / "Not signed in" | Account plate (icon + word): SIGNED IN / SIGNED OUT / SIGNING IN |
| 14 | **Sign in to Yoto** (accent), shown when signed out, enabled when not busy | Same |
| 15 | **Sign out**, shown when signed in, enabled when not busy | Same |
| 16 | **Settings** toggles the settings panel | Same (the Settings view replaces the main area until it is closed) |

### Settings panel

| # | Avalonia behaviour | Goo |
|---|---|---|
| 17 | "Using <source>": built-in client ID, the environment variable, or a custom ID from Settings | Same |
| 18 | Custom client ID text box, placeholder "Custom client ID (leave empty to use the built-in one)" | Same |
| 19 | **Save** stores it. A different effective ID signs you out ("Client ID changed. Sign in to Yoto again.") and closes Settings | Same |
| 20 | **Use built-in default** clears it and saves | Same |
| 21 | Help text on registering your own app (dashboard.yoto.dev, redirect URI, scopes) | Same |
| 22 | "Where your Yoto login is kept": the token store description | Same |
| 23 | Warning when only the plain file store is available | Same, as a CAUTION plate + text |
| 24 | — | Appearance: Follow the system / Deck / Daylight, plus a readout of the OS reduced-motion and contrast settings |

### Empty state (nothing opened yet)

| # | Avalonia behaviour | Goo |
|---|---|---|
| 25 | "Make a Yoto card" with "Pick an audiobook (.m4b, for example one exported by Oahu) or a folder of music files." | Same text, with the two buttons as the only primary actions on screen |
| 26 | **Choose audiobook...**: file picker (Audiobooks `*.m4b;*.m4a`), opening in the last folder | Same, through Goo's native file dialog (`Window.ShowFileDialogAsync`) |
| 27 | **Choose music folder...**: folder picker, opening in the last folder | Same |
| 28 | — | **New:** drop an audiobook file or a music folder anywhere on the window (Goo native file drop) |

### Review (a book or folder is open)

| # | Avalonia behaviour | Goo |
|---|---|---|
| 29 | Cover image 256×256 (uniform-to-fill), from the file, a cover file in the folder, or the user | Same (decoded off the UI thread with `ImageSource.Decode`). BMP covers, which Goo cannot decode, show a "Cover not shown" placeholder but are still uploaded |
| 30 | **Card title** text box | Same |
| 31 | Summary: artist · duration · N tracks, plus the "no chapters found" / "Yoto shows exact lengths after upload" notes | Same |
| 32 | **Choose cover...**: image picker (`*.jpg;*.jpeg;*.png`) | Same |
| 33 | "N of M tracks selected · total" | Same (in the track panel header) |
| 34 | Problems text (Yoto limits: too many tracks, track too large, nothing selected) in red | ALERT plate + text above the list |
| 35 | Track rows: include checkbox, number, editable title, duration, size | Same |
| 36 | ▲ ▼ move buttons, music only | Same (icon buttons, with accessible names "Move up"/"Move down") |
| 37 | **Choose audiobook...** / **Choose music folder...** to open something else | Same (in the source strip above the review) |

### Work and results (footer)

| # | Avalonia behaviour | Goo |
|---|---|---|
| 38 | Error text (red, wraps) | ALERT band at the top of the content, with a dismiss button |
| 39 | Status text ("Reading …", "Waiting for you to sign in in your browser...", upload messages, "Done…", "Canceled…") | Same, in the job dock |
| 40 | Progress bar 0–1 while busy | Segmented level bar + percentage in the job dock |
| 41 | **Cancel** while busy (sign-in wait or upload) | Same; Escape also cancels |
| 42 | **Upload to Yoto** (accent), enabled when signed in, not busy and without problems | Same, always at the bottom right |
| 43 | **Open in Yoto** after a successful upload | Same |
| 44 | Sign-in opens the browser and waits up to 5 minutes | Same (unchanged logic) |
| 45 | Client rejected (sign-in or upload) opens Settings with an explanation | Same |
| 46 | Session expired during upload: signed out, "Sign in again, then press Upload to resume." | Same |
| 47 | Upload resumes after cancel or failure | Same (unchanged Core logic) |
| 48 | — | Quitting during an upload or sign-in asks first ("Finished tracks are kept…") |

### Developer aids

| # | Behaviour | Goo |
|---|---|---|
| 49 | — | `WAIKIKI_UI_SNAPSHOT_DIR=<dir>` renders every screen in Deck, Daylight and both high-contrast variants to PNG with `Window.CaptureAsync`, using fixture data in a temporary data folder. It never touches the network, the OS secret store or real settings, then quits |
| 50 | — | `WAIKIKI_THEME=deck\|daylight`, `WAIKIKI_CONTRAST=1` and `WAIKIKI_ACCENT=#RRGGBB` force a look for reviews |

## Architecture

- `src/Waikiki.Presentation`: UI-agnostic view models (`MainViewModel`, `TrackItemViewModel`, `Formatting`, `UiProgress[T]`). They reference CommunityToolkit.Mvvm and Waikiki.Core, never a UI framework. Every change notification passes its property name explicitly (gsharp#6478). Progress reports go through `UiPost`, which falls back to the creating `SynchronizationContext`. The token store, HTTP client and browser launcher can be injected, so tests and snapshot mode never touch the real Keychain/DPAPI/Secret Service or Yoto.
- `src/Waikiki.App`: the Goo window. `Deck.gs` (tokens; the accent is one token, `Palette.WithAccent`), `Ui.gs` (Deck components, copied from Maui), `Icons.gs`, `Shell.gs` (layout), `Snapshots.gs` (snapshot mode), `Fonts/` (Barlow Condensed and IBM Plex, SIL OFL 1.1).
- `tests/Waikiki.Presentation.Tests`: view-model tests with an in-memory token store and an offline HTTP handler.

## Known gaps and differences

See the status column above; anything not listed there is unchanged. Goo-specific limits:

- **Linux:** Wayland only. File dialogs need the XDG desktop portal (`xdg-desktop-portal` plus a backend such as `-gtk` or `-gnome`). There is no native menu, which is why About is in the window.
- **Accessibility:** buttons, plates and the dock have accessible names and roles, but there has been no VoiceOver/NVDA/Orca pass yet.
- **Accent:** one token. The saved `accent` setting or `WAIKIKI_ACCENT` override it, and selection fills, strong frames and on-accent text are re-derived from it. There is no picker in Settings yet.
- **Not yet verified on real hardware:** the Goo app was run and rendered on macOS (arm64) only. The Windows x64 and Linux x64 builds publish and package, but nobody has launched their windows yet.
- **Verification on this branch:** `dotnet build Waikiki.slnx` gives 0 warnings and 0 errors (Debug and Release). Tests: Mp4 16, Yoto 29, Core 41 and Presentation 17, all passing. The CI steps run locally: Release build, `dotnet test --no-build`, `--smoke-test`, and `build/build-macos.sh` with the packaged app's smoke test and snapshot run. Snapshot mode renders 51 screens.
