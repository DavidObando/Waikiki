package Waikiki.App

import Goo
import Goo.Widgets
import System
import System.Collections.Generic
import System.Collections.Specialized
import System.IO
import System.Reflection
import System.Threading
import System.Threading.Tasks
import Waikiki.Presentation

/// The whole Goo front-end: one Cell owns the header, the content (start, review or settings), the
/// job dock and the dialogs. MainViewModel stays the single source of truth; every change
/// notification (from any thread) schedules one coalesced rebuild on the UI thread.
partial class Shell : Cell {
    private let vm MainViewModel
    private let fonts []FontSource
    private var window Window? = nil
    private var rebuildQueued int32 = 0

    // Appearance
    private var choice ThemeChoice = ThemeChoice.Deck
    private var followSystem bool = true
    private var themeOverridden bool = false
    private var forceContrast bool = Environment.GetEnvironmentVariable("WAIKIKI_CONTRAST") == "1"
    private var accent Color? = nil
    private var p Palette = Palettes.Deck(false)

    // Cover image: decoded off the UI thread once per change.
    private var cover ImageSource? = nil
    private var coverUnreadable bool = false

    // Dialogs and window state
    private var aboutOpen bool = false
    private var quitOpen bool = false
    private var closeApproved bool = false
    private var dropHover bool = false
    // Snapshot aid: which track row's title field gets `focusHandle` (-1 = none).
    private var focusTrack int32 = -1
    private let focusHandle ElementHandle = ElementHandle()
    private let snapshotDir string? = Environment.GetEnvironmentVariable("WAIKIKI_UI_SNAPSHOT_DIR")

    /// `savedTheme`/`savedAccent` come from the settings file, read before the window opens so the
    /// first frame already has the right theme.
    init(vm MainViewModel, fonts []FontSource, savedTheme string, savedAccent string?) {
        this.vm = vm
        this.fonts = fonts
        followSystem = savedTheme != "deck" && savedTheme != "daylight"
        choice = if savedTheme == "daylight" { ThemeChoice.Daylight } else { ThemeChoice.Deck }
        accent = Palettes.ParseAccent(Environment.GetEnvironmentVariable("WAIKIKI_ACCENT") ?? savedAccent)
        vm.PropertyChanged += (s object?, e System.ComponentModel.PropertyChangedEventArgs) -> {
            if e.PropertyName == "CoverBytes" {
                DecodeCover(vm.CoverBytes, vm.CoverVersion)
            }
            QueueRebuild()
        }
        vm.Tracks.CollectionChanged += (s object?, e NotifyCollectionChangedEventArgs) -> QueueRebuild()
    }

    prop SnapshotMode bool -> snapshotDir != nil

    prop ReducedMotion bool -> window?.Preferences.ReducedMotion ?? false

    /// Coalesce any number of view-model notifications (from any thread) into one rebuild.
    private func QueueRebuild() {
        guard let w = window else {
            return
        }
        if Interlocked.Exchange(ref rebuildQueued, 1) == 0 {
            let _ = w.Post(() -> {
                Interlocked.Exchange(ref rebuildQueued, 0)
                Rebuild()
            })
        }
    }

    private func PostToUi(action Action) {
        if let w = window {
            let _ = w.Post(action)
        }
    }

    // ---- lifecycle ------------------------------------------------------------

    protected override func Mounted() {
        window = Host
        let w = Host
        vm.UiPost = (action Action) -> {
            let _ = w.Post(action)
        }
        // WAIKIKI_THEME=deck|daylight overrides the saved choice (handy for reviews).
        let envTheme = Environment.GetEnvironmentVariable("WAIKIKI_THEME")
        if envTheme != nil && envTheme.Equals("daylight", StringComparison.OrdinalIgnoreCase) {
            followSystem = false
            choice = ThemeChoice.Daylight
            themeOverridden = true
        } else if envTheme != nil && envTheme.Equals("deck", StringComparison.OrdinalIgnoreCase) {
            followSystem = false
            choice = ThemeChoice.Deck
            themeOverridden = true
        }
        if SnapshotMode || ReducedMotion {
            Ui.TransitionMs = 0.0
        }
        ApplyTheme()
        w.PreferencesChanged += (prefs PlatformPreferences) -> {
            Ui.TransitionMs = if SnapshotMode || (prefs.ReducedMotion ?? false) { 0.0 } else { 120.0 }
            ApplyTheme()
            Rebuild()
        }
        w.KeyPressed += (key Key, mods KeyModifiers) -> OnKey(key, mods)
        w.NativeFileDropEnabled = true
        if let dir = snapshotDir {
            Run((ct CancellationToken) -> SnapshotAsync(dir))
        } else {
            Run((ct CancellationToken) -> StartAsync())
        }
    }

    private async func StartAsync() {
        await vm.InitializeAsync()
        if !themeOverridden {
            let saved = vm.ThemePreference
            followSystem = saved != "deck" && saved != "daylight"
            if !followSystem {
                choice = if saved == "daylight" { ThemeChoice.Daylight } else { ThemeChoice.Deck }
            }
            ApplyTheme()
        }
        Rebuild()
    }

    private func ApplyTheme() {
        guard let w = window else {
            return
        }
        let prefs = w.Preferences
        if followSystem {
            choice = if prefs.Theme == SystemTheme.Light { ThemeChoice.Daylight } else { ThemeChoice.Deck }
        }
        let hc = forceContrast || (prefs.HighContrast ?? false)
        p = Palettes.For(choice, hc, accent)
        w.Theme = Palettes.BuildTheme(p, fonts)
        w.FrameTheme = if p.Dark { SystemTheme.Dark } else { SystemTheme.Light }
    }

    private func SetTheme(next ThemeChoice, follow bool) {
        followSystem = follow
        choice = next
        ApplyTheme()
        if !SnapshotMode {
            vm.ThemePreference = if follow { "system" } else { ThemeName(next) }
        }
    }

    private func ThemeName(t ThemeChoice) string -> if t == ThemeChoice.Daylight { "daylight" } else { "deck" }

    /// Close policy: quitting while an upload or sign-in runs asks first.
    func OnWindowClosing() bool {
        if closeApproved || !vm.IsBusy || SnapshotMode {
            return true
        }
        quitOpen = true
        Rebuild()
        return false
    }

    private func QuitNow() {
        quitOpen = false
        vm.Cancel()
        closeApproved = true
        window?.RequestClose()
    }

    private func OnKey(key Key, mods KeyModifiers) {
        if aboutOpen || quitOpen {
            return
        }
        let command = mods.HasPrimary
        if key == Key.Escape && vm.CanCancel {
            vm.Cancel()
        } else if command && key == Key.O && vm.CanOpenBook {
            if mods.HasShift {
                Run((ct CancellationToken) -> ChooseMusicFolderAsync())
            } else {
                Run((ct CancellationToken) -> ChooseAudiobookAsync())
            }
        } else if command && key == Key.Comma {
            vm.ToggleSettings()
        } else {
            return
        }
        Rebuild()
    }

    // ---- file dialogs and drops ------------------------------------------------------

    private func StartFolder() string {
        if let last = vm.LastFolder {
            if Directory.Exists(last) {
                return last
            }
        }
        return ""
    }

    private async func PickFileAsync(title string, filterName string, pattern string) Task[string?] {
        guard let w = window else {
            return nil
        }
        let options = FileDialogOptions(title, StartFolder(), false, []FileDialogFilter{FileDialogFilter(filterName, pattern)})
        let result = await w.ShowFileDialogAsync(FileDialogKind.OpenFile, options)
        if result.IsSuccess && result.Paths.Count > 0 {
            return result.Paths[0]
        }
        return nil
    }

    private async func ChooseAudiobookAsync() {
        if let path = await PickFileAsync("Choose an audiobook", "Audiobooks", "m4b;m4a") {
            vm.IsSettingsOpen = false
            await vm.OpenBookAsync(path)
        }
    }

    private async func ChooseMusicFolderAsync() {
        guard let w = window else {
            return
        }
        let result = await w.ShowFileDialogAsync(FileDialogKind.Folder, FileDialogOptions("Choose a folder of music files", StartFolder(), false))
        if result.IsSuccess && result.Paths.Count > 0 {
            vm.IsSettingsOpen = false
            await vm.OpenMusicFolderAsync(result.Paths[0])
        }
    }

    private async func ChooseCoverAsync() {
        if let path = await PickFileAsync("Choose a cover image", "Images", "jpg;jpeg;png") {
            vm.SetCoverFromFile(path)
        }
    }

    private func DropQuery(e DragEvent) DragEffect {
        if e.Data.Value is NativeFileDrop && vm.CanOpenBook {
            return DragEffect.Copy
        }
        return DragEffect.None
    }

    private func DropChanged(e DragEvent) {
        if e.Kind == DragEventKind.Enter || e.Kind == DragEventKind.Move {
            if !dropHover {
                dropHover = true
                Rebuild()
            }
            return
        }
        dropHover = false
        Rebuild()
        if e.Kind != DragEventKind.Drop {
            return
        }
        guard let drop = e.Data.Value as NativeFileDrop? else {
            return
        }
        if drop.IsPreview || drop.Paths.Count == 0 || !vm.CanOpenBook {
            return
        }
        let path = drop.Paths[0]
        let ext = Path.GetExtension(path).ToLowerInvariant()
        if vm.HasProject && (ext == ".jpg" || ext == ".jpeg" || ext == ".png") {
            // An image dropped on an open card replaces its cover.
            vm.SetCoverFromFile(path)
            return
        }
        vm.IsSettingsOpen = false
        let _ = vm.OpenPathAsync(path)
    }

    // ---- cover ---------------------------------------------------------------------------

    private func DecodeCover(bytes []uint8, version int32) {
        if bytes.Length == 0 {
            PostToUi(() -> SetCover(nil, false, version))
            return
        }
        let _ = Task.Run(() -> {
            var decoded ImageSource? = nil
            try {
                decoded = ImageSource.Decode(ReadOnlyMemory[uint8](bytes), nil, CancellationToken.None)
            } catch (e Exception) {
                // BMP and other formats Goo cannot decode: the cover is still uploaded, just not previewed.
                decoded = nil
            }
            let result = decoded
            PostToUi(() -> SetCover(result, result == nil, version))
        })
    }

    private func SetCover(image ImageSource?, unreadable bool, version int32) {
        if version != vm.CoverVersion {
            image?.Dispose()
            return
        }
        cover?.Dispose()
        cover = image
        coverUnreadable = unreadable
        Rebuild()
    }

    // ---- build ---------------------------------------------------------------------------

    protected override func Build() Blob {
        let content = if vm.IsSettingsOpen { SettingsPage() } else if vm.HasProject { ReviewPage() } else { StartPage() }
        let main = Column{
            Flex: 1.0,
            MinWidth: 0.0,
            MinHeight: 0.0,
            DropTarget: DropTarget((e DragEvent) -> DropQuery(e), (e DragEvent) -> DropChanged(e)),
            OutlineWidth: if dropHover { 2.0 } else { 0.0 },
            OutlineOffset: -2.0,
            OutlineColor: p.Accent,
        }
        if vm.HasError {
            main.Add(ErrorBand())
        }
        main.Add(content)
        return Column{
            Width: Length.Percent(100.0),
            Height: Length.Percent(100.0),
            BackgroundColor: p.Bg,
            Color: p.Ink,
            HeaderDeck(),
            main,
            JobDock(),
            AboutDialog(),
            QuitDialog(),
        }
    }

    // ---- header ----------------------------------------------------------------------------

    private func AccountState() PlateState {
        if vm.IsSigningIn {
            return PlateState.Busy
        }
        return if vm.IsSignedIn { PlateState.Nominal } else { PlateState.Standby }
    }

    private func AccountWord(state PlateState) string {
        return switch state {
            case PlateState.Busy: "Signing in"
            case PlateState.Nominal: "Signed in"
            default: "Signed out"
        }
    }

    private func HeaderDeck() Blob {
        let state = AccountState()
        let right = Row{
            Gap: 8.0,
            AlignItems: AlignItems.Center,
            FlexShrink: 0.0,
        }
        if vm.IsSignedIn {
            right.Add(Ui.Btn(p, "Sign out", Ui.Async(() -> vm.SignOutAsync()), BtnKind.Secondary, !vm.CanOpenBook, Icons.SignOut))
        } else {
            right.Add(Ui.Btn(p, "Sign in to Yoto", Ui.Async(() -> vm.SignInAsync()), BtnKind.Primary, !vm.CanSignIn, Icons.User))
        }
        right.Add(Ui.VDivider(p, 28.0))
        right.Add(Ui.Btn(p, "Settings", () -> vm.ToggleSettings(), if vm.IsSettingsOpen { BtnKind.Secondary } else { BtnKind.Ghost }, false, Icons.Settings))
        right.Add(Ui.Btn(p, "About", () -> { aboutOpen = true }, BtnKind.Ghost, false, Icons.Info))
        return Row{
            Height: 60.0,
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            BackgroundColor: p.Surface,
            BorderWidth: Edges{Bottom: if p.HighContrast { 2.0 } else { 1.0 }},
            BorderColor: Edges[Color]{Bottom: p.LineStrong},
            Padding: Edges{Right: 16.0},
            Gap: 16.0,
            Row{
                Padding: Edges(0.0, 20.0),
                Height: Length.Percent(100.0),
                AlignItems: AlignItems.Center,
                FlexShrink: 0.0,
                BackgroundColor: p.Bg,
                BorderWidth: Edges{Right: 1.0},
                BorderColor: Edges[Color]{Right: p.Line},
                AccessibilityName: "Waikiki",
                Ui.Display("Waikiki", p.Accent, 26.0),
            },
            Column{
                Gap: 3.0,
                FlexShrink: 0.0,
                Ui.Caps("Yoto account", p.Muted, 12.0),
                Ui.Plate(p, state, AccountWord(state)),
            },
            Ui.VDivider(p, 32.0),
            Column{
                Flex: 1.0,
                MinWidth: 0.0,
                Ui.Line("Turn audiobooks and music into Yoto cards", p.Muted, 13.0),
            },
            right,
        }
    }

    // ---- error band --------------------------------------------------------------------------

    private func ErrorBand() Blob {
        let actions = Row{Gap: 8.0, AlignItems: AlignItems.Center, FlexShrink: 0.0}
        if vm.ErrorText.Contains("Settings") && !vm.IsSettingsOpen {
            actions.Add(Ui.Btn(p, "Settings", () -> { vm.IsSettingsOpen = true }, BtnKind.Ghost, false, Icons.Settings))
        }
        actions.Add(Button{
            OnClick: () -> vm.DismissError(),
            Width: 32.0,
            Height: 32.0,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            HoverStyle: Style{BackgroundColor: p.Hover},
            FocusStyle: Style{OutlineWidth: 2.0, OutlineOffset: 2.0, OutlineColor: p.Accent},
            AccessibilityName: "Dismiss",
            Cursor: Cursor.Pointer,
            Ui.Icon(Icons.Close, 16.0, p.Muted),
        })
        return Column{
            FlexShrink: 0.0,
            BackgroundColor: p.Surface2,
            BorderWidth: Edges{Bottom: 1.0},
            BorderColor: Edges[Color]{Bottom: p.Line},
            Accessibility: Accessibility{Role: AccessibilityRole.Alert, Name: "Alert: " + vm.ErrorText},
            Container{Height: 3.0, Width: Length.Percent(100.0), BackgroundColor: p.AlertText},
            Row{
                Padding: Edges(10.0, 20.0),
                Gap: 14.0,
                AlignItems: AlignItems.Center,
                Ui.Plate(p, PlateState.Alert, "Alert"),
                Column{Flex: 1.0, MinWidth: 0.0, Ui.Body(vm.ErrorText, p.Ink, 14.0)},
                actions,
            },
        }
    }

    // ---- start page --------------------------------------------------------------------------

    private func StartPage() Blob {
        return Column{
            Flex: 1.0,
            MinHeight: 0.0,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            Gap: 18.0,
            Padding: 24.0,
            OverflowY: Overflow.Scroll,
            Ui.HexField(p, 320.0, 110.0),
            Ui.Display("Make a Yoto card", p.Ink, 30.0),
            Text{
                Content: "Pick an audiobook (.m4b, for example one exported by Oahu) or a folder of music files.",
                FontSize: 15.0,
                LineHeight: 1.4,
                Color: p.Muted,
                TextAlign: TextAlign.Center,
                MaxWidth: 520.0,
            },
            Row{
                Gap: 16.0,
                FlexShrink: 0.0,
                ChoiceTile("Choose audiobook…", "An .m4b or .m4a file", Icons.Book, Ui.Async(() -> ChooseAudiobookAsync()), "book"),
                ChoiceTile("Choose music folder…", "A folder of songs", Icons.Music, Ui.Async(() -> ChooseMusicFolderAsync()), "music"),
            },
            Row{
                Gap: 6.0,
                AlignItems: AlignItems.Center,
                Ui.Icon(Icons.Drop, 15.0, if dropHover { p.Accent } else { p.Muted }),
                Ui.Line("Or drop a book file or a music folder anywhere in this window.", if dropHover { p.Accent } else { p.Muted }, 13.0),
            },
        }
    }

    /// A large choice button: the start page's two primary actions.
    private func ChoiceTile(label string, sub string, icon VectorPath, onClick Callback, key string) Blob {
        let disabled = !vm.CanOpenBook
        let border = if p.HighContrast { 2.0 } else { 1.0 }
        return Button{
            Key: key,
            OnClick: onClick,
            Disabled: disabled,
            Width: 248.0,
            Height: 140.0,
            FlexDirection: FlexDirection.Column,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            Gap: 10.0,
            BackgroundColor: p.Surface,
            BorderWidth: border,
            BorderColor: if disabled { p.Line } else { p.LineStrong },
            Cursor: if disabled { Cursor.Default } else { Cursor.Pointer },
            HoverStyle: Style{BackgroundColor: p.Surface2, BorderColor: p.Accent},
            ActiveStyle: Style{Transform: Transform.Scaling(0.98)},
            FocusStyle: Style{OutlineWidth: 2.0, OutlineOffset: 2.0, OutlineColor: p.Accent},
            TransitionMs: Ui.TransitionMs,
            AccessibilityName: label,
            Ui.Icon(icon, 34.0, if disabled { p.Disabled } else { p.Accent }),
            Ui.Caps(label, if disabled { p.Disabled } else { p.Ink }, 17.0, 600.0),
            Text{Content: sub, FontSize: 13.0, Color: p.Muted},
            Ui.Chamfer(p, border),
        }
    }

    // ---- job dock ------------------------------------------------------------------------------

    private func DockState() PlateState {
        if vm.IsBusy {
            return PlateState.Busy
        }
        if vm.HasError {
            return PlateState.Alert
        }
        if vm.HasResult {
            return PlateState.Nominal
        }
        if vm.StatusText.Length > 0 {
            return PlateState.Info
        }
        return PlateState.Standby
    }

    private func DockWord(state PlateState) string {
        return switch state {
            case PlateState.Busy: if vm.BusyTitle.Length > 0 { vm.BusyTitle } else { "Busy" }
            case PlateState.Alert: "Failed"
            case PlateState.Nominal: "Done"
            case PlateState.Info: "Note"
            default: if vm.CanUpload { "Ready" } else { "Idle" }
        }
    }

    private func DockText() string {
        if vm.StatusText.Length > 0 {
            return vm.StatusText
        }
        if vm.HasError {
            return "See the message above."
        }
        if !vm.HasProject {
            return "Choose an audiobook or a music folder to begin."
        }
        if !vm.IsSignedIn {
            return "Sign in to Yoto to upload this card."
        }
        if vm.HasProblems {
            return "Fix the problems listed above the tracks to upload."
        }
        return "Ready to upload “${vm.CardTitle}”."
    }

    private func JobDock() Blob {
        let state = DockState()
        let dock = Row{
            Height: 56.0,
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            Gap: 14.0,
            Padding: Edges(0.0, 16.0),
            BackgroundColor: p.Surface,
            BorderWidth: Edges{Top: if p.HighContrast { 2.0 } else { 1.0 }},
            BorderColor: Edges[Color]{Top: p.LineStrong},
            Accessibility: Accessibility{Role: AccessibilityRole.Status, Name: DockWord(state) + ": " + DockText()},
            Ui.Plate(p, state, DockWord(state)),
        }
        if vm.IsBusy {
            let fraction float64? = if vm.IsUploading { vm.Progress } else { nil }
            dock.Add(Container{
                Width: 200.0,
                FlexShrink: 0.0,
                FlexDirection: FlexDirection.Row,
                if fraction == nil && !ReducedMotion && !SnapshotMode {
                    SweepProps{P: p, Key: "sweep"}
                } else {
                    Ui.LevelBar(p, fraction, 20, 12.0)
                },
            })
            if let f = fraction {
                dock.Add(Text{Content: "${int32(f * 100.0),3}%", FontFamily: Fonts.Mono, FontSize: 13.0, Color: p.Ink, Width: 44.0, FlexShrink: 0.0, TextWrap: TextWrap.NoWrap})
            }
        }
        dock.Add(Text{
            Content: DockText(),
            FontSize: 14.0,
            Color: if vm.IsBusy || vm.HasResult { p.Ink } else { p.Muted },
            Flex: 1.0,
            MinWidth: 0.0,
            TextWrap: TextWrap.NoWrap,
            TextTrimming: TextTrimming.Ellipsis,
        })
        if vm.IsBusy {
            dock.Add(Ui.Btn(p, "Cancel", () -> vm.Cancel(), BtnKind.Secondary, !(vm.CanCancel || SnapshotMode), Icons.Close))
        }
        if vm.HasResult && !vm.IsBusy {
            dock.Add(Ui.Btn(p, "Open in Yoto", () -> vm.OpenCard(), BtnKind.Secondary, false, Icons.External))
        }
        if vm.HasProject {
            dock.Add(Ui.Btn(p, "Upload to Yoto", Ui.Async(() -> vm.UploadAsync()), BtnKind.Primary, !vm.CanUpload, Icons.Upload, "upload"))
        }
        return dock
    }

    // ---- dialogs ---------------------------------------------------------------------------------

    private func AboutDialog() Blob {
        if !aboutOpen {
            return Container{Display: Display.None}
        }
        return Dialog{
            Key: "about",
            Open: true,
            Preset: DialogPreset.Custom,
            DismissPolicy: DialogDismissPolicy.EscapeAndBackdrop,
            AccessibilityName: "About Waikiki",
            Content: Column{
                Gap: 10.0,
                Width: 360.0,
                Padding: Edges{Top: 4.0},
                Ui.Display("Waikiki", p.Accent, 32.0),
                Ui.Body("Turn audiobooks and music into Yoto cards", p.Ink, 15.0),
                Ui.Mono("Version " + VersionText(), p.Muted, 13.0),
                Ui.Divider(p),
                Ui.Body("Copyright © 2026 David Obando", p.Muted, 13.0),
                Ui.Body("Not affiliated with Yoto.", p.Muted, 13.0),
                Ui.Body("Built with G# and Goo. Fonts: Barlow Condensed and IBM Plex (SIL OFL 1.1).", p.Muted, 12.5),
            },
            Footer: Row{
                Width: Length.Percent(100.0),
                JustifyContent: JustifyContent.End,
                Ui.Btn(p, "Close", () -> { aboutOpen = false }, BtnKind.Primary),
            },
            OnOpenChange: (isOpen bool) -> {
                if !isOpen {
                    aboutOpen = false
                }
            },
            Style: Style{BorderColor: p.LineStrong, BorderWidth: if p.HighContrast { 2.0 } else { 1.0 }, BackgroundColor: p.Surface},
        }
    }

    private func QuitDialog() Blob {
        if !quitOpen {
            return Container{Display: Display.None}
        }
        let message = if vm.IsUploading {
            "“${vm.CardTitle}” is still uploading. Quitting stops it. Tracks that already arrived are kept, and pressing Upload to Yoto later picks up where it left off."
        } else {
            "Waikiki is still busy (${vm.BusyTitle.ToLowerInvariant()}). Quitting cancels it."
        }
        return Dialog{
            Key: "quit",
            Open: true,
            Preset: DialogPreset.Confirm,
            Tone: Tone.Warning,
            Title: "Quit while working?",
            Content: Column{Gap: 12.0, Width: 420.0, Ui.Body(message, p.Ink, 14.0)},
            ConfirmText: "Stop and Quit",
            CancelText: "Keep Working",
            OnConfirm: () -> QuitNow(),
            OnCancel: () -> { quitOpen = false },
            OnOpenChange: (isOpen bool) -> {
                if !isOpen {
                    quitOpen = false
                }
            },
            Style: Style{BorderColor: p.LineStrong, BorderWidth: if p.HighContrast { 2.0 } else { 1.0 }, BackgroundColor: p.Surface},
        }
    }

    shared {
        /// The app version (for example "0.1.14"), without the git hash Nerdbank.GitVersioning appends.
        func VersionText() string {
            let assembly = Assembly.GetEntryAssembly() ?? typeof(Shell).Assembly
            let attribute = assembly.GetCustomAttribute[AssemblyInformationalVersionAttribute]()
            let text = attribute?.InformationalVersion ?? assembly.GetName().Version?.ToString() ?? "unknown"
            let plus = text.IndexOf('+')
            return if plus > 0 { text.Substring(0, plus) } else { text }
        }
    }
}

/// Indeterminate progress: a slow segment sweep. Mounted only when the OS allows motion;
/// reduced motion shows the static hatched bar instead.
data struct SweepProps {
    var P Palette
    var Key string?
}

func operator implicit(value SweepProps) Blob -> Cell.Mount[SweepProps, SweepBar](value, value.Key)

class SweepBar : Cell[SweepProps] {
    private var phase int32 = 0

    protected override func Mounted() {
        let _ = Every(100.0, () -> {
            phase = (phase + 1) % 26
        })
    }

    protected override func Build() Blob {
        let p = Props.P
        let at = phase
        return Shape{
            Height: 12.0,
            Flex: 1.0,
            Draw: (painter Painter, size LayoutSize) -> {
                let segments = 20
                let gap = 2.0
                let w = (size.Width - gap * float64(segments - 1)) / float64(segments)
                for i in 0 ... segments {
                    let d = at - 3 - i
                    let lit = d >= 0 && d < 4
                    painter.Fill = Paint(if lit { p.Accent.WithAlpha(1.0 - float64(d) * 0.2) } else { p.Surface2 })
                    painter.Rect(float64(i) * (w + gap), 0.0, w, size.Height)
                }
            },
            AccessibilityName: "In progress",
        }
    }
}
