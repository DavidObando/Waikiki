package Waikiki.Presentation

import CommunityToolkit.Mvvm.ComponentModel
import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Diagnostics
import System.IO
import System.Net.Http
import System.Threading
import System.Threading.Tasks
import Waikiki.Core
import Waikiki.Core.Music
import Waikiki.Core.Storage
import Waikiki.Mp4
import Waikiki.Yoto

/// What the view model needs from the outside world. Every field has a working default; tests and the
/// UI snapshot mode replace them so they never touch the real data folder, OS secret store, Yoto or browser.
class MainViewModelOptions {
    /// Data folder (settings, resumable job state, fallback token file). Default: WAIKIKI_DATA_DIR, else the per-user folder.
    var DataDirectory string? = nil

    /// Picks the token store for a data folder. Default: the OS secret store, else a user-only file.
    var TokenStoreFactory Func[string, Task[TokenStoreChoice]]? = nil

    /// HTTP client for Yoto. Default: a new HttpClient.
    var Http HttpClient? = nil

    /// Opens a URL in the browser. Default: the OS shell.
    var OpenUrl Action[string]? = nil

    /// Reads an environment variable (only WAIKIKI_YOTO_CLIENT_ID today). Default: the process environment.
    var GetEnvironment Func[string, string?]? = nil
}

/// The whole app state for the window: account, settings, the opened book or folder, and the upload.
/// UI-agnostic: the Goo window renders it and calls its methods; nothing here references a UI framework.
/// Property names are passed explicitly to SetProperty/OnPropertyChanged ([CallerMemberName] is nil in G#, gsharp#6478).
class MainViewModel : ObservableObject {
    private let appData string
    private let settingsStore AppSettingsStore
    private let tokenStoreFactory Func[string, Task[TokenStoreChoice]]
    private let http HttpClient
    private let openUrl Action[string]
    private let getEnvironment Func[string, string?]
    private let uiContext SynchronizationContext? = SynchronizationContext.Current
    private var settings AppSettings = AppSettings()
    private var session YotoSession? = nil
    private var project PlaylistProject? = nil
    private var cts CancellationTokenSource? = nil

    init(options MainViewModelOptions) {
        appData = options.DataDirectory ?? DefaultDataDirectory()
        settingsStore = AppSettingsStore(AppPaths.SettingsFile(appData))
        tokenStoreFactory = options.TokenStoreFactory ?? (dir string) -> TokenStoreFactory.CreateAsync(dir, ProcessCommandRunner())
        http = options.Http ?? HttpClient()
        openUrl = options.OpenUrl ?? (url string) -> {
            let _ = Process.Start(ProcessStartInfo{FileName: url, UseShellExecute: true})
        }
        getEnvironment = options.GetEnvironment ?? (name string) -> Environment.GetEnvironmentVariable(name)
    }

    shared {
        /// WAIKIKI_DATA_DIR when set, else the per-user application data folder.
        func DefaultDataDirectory() string {
            let overrideDir = Environment.GetEnvironmentVariable("WAIKIKI_DATA_DIR")
            return if string.IsNullOrEmpty(overrideDir) { AppPaths.AppData() } else { overrideDir }
        }
    }

    /// The data folder in use.
    prop DataDirectory string -> appData

    /// A book or music folder to open as soon as the window has loaded (from the command line).
    prop StartupPath string? {
        get;
        set;
    }

    /// Runs an action on the UI thread. The window sets this; otherwise actions are posted to the
    /// SynchronizationContext the view model was created on, or run inline when there is none (tests).
    var UiPost Action[Action]? = nil

    func PostToUi(action Action) {
        if let post = UiPost {
            post(action)
        } else if let ctx = uiContext {
            ctx.Post((state object?) -> action(), nil)
        } else {
            action()
        }
    }

    // ---- settings and account ---------------------------------------------------------

    private var clientId string = ""
    /// The custom client ID typed in Settings; empty means "use the built-in one".
    prop ClientId string {
        get { return clientId }
        set { SetProperty(ref clientId, value ?? "", "ClientId") }
    }

    private var clientSourceText string = ""
    prop ClientSourceText string {
        get { return clientSourceText }
        private set { SetProperty(ref clientSourceText, value, "ClientSourceText") }
    }

    private var isSettingsOpen bool = false
    prop IsSettingsOpen bool {
        get { return isSettingsOpen }
        set { SetProperty(ref isSettingsOpen, value, "IsSettingsOpen") }
    }

    private var isSignedIn bool = false
    prop IsSignedIn bool {
        get { return isSignedIn }
        private set {
            if SetProperty(ref isSignedIn, value, "IsSignedIn") {
                RefreshDerived()
            }
        }
    }

    private var isSigningIn bool = false
    /// True while the browser sign-in is waiting for the user.
    prop IsSigningIn bool {
        get { return isSigningIn }
        private set { SetProperty(ref isSigningIn, value, "IsSigningIn") }
    }

    private var storeDescription string = ""
    prop StoreDescription string {
        get { return storeDescription }
        private set { SetProperty(ref storeDescription, value, "StoreDescription") }
    }

    private var storeIsPlainFile bool = false
    prop StoreIsPlainFile bool {
        get { return storeIsPlainFile }
        private set { SetProperty(ref storeIsPlainFile, value, "StoreIsPlainFile") }
    }

    /// Saved theme: "system", "deck", "daylight", "unit01", "unit02", or "mono".
    prop ThemePreference string {
        get { return settings.Theme }
        set {
            let normalized = AppSettings.NormalizeTheme(value)
            if normalized != settings.Theme {
                settings.Theme = normalized
                OnPropertyChanged("ThemePreference")
                let _ = SaveSettingsQuietlyAsync()
            }
        }
    }

    /// Whether to display bilingual Japanese telemetry micro-tags in chrome headers.
    prop BilingualTagsPreference bool {
        get { return settings.BilingualTags }
        set {
            if settings.BilingualTags != value {
                settings.BilingualTags = value
                OnPropertyChanged("BilingualTagsPreference")
                let _ = SaveSettingsQuietlyAsync()
            }
        }
    }

    /// Optional accent override from settings ("#RRGGBB"); nil keeps the theme's accent.
    prop AccentOverride string? -> settings.Accent

    prop LastFolder string? -> settings.LastFolder

    // ---- current book ---------------------------------------------------------------

    private var hasProject bool = false
    prop HasProject bool {
        get { return hasProject }
        private set {
            if SetProperty(ref hasProject, value, "HasProject") {
                RefreshDerived()
            }
        }
    }

    private var cardTitle string = ""
    prop CardTitle string {
        get { return cardTitle }
        set { SetProperty(ref cardTitle, value ?? "", "CardTitle") }
    }

    private var bookSummary string = ""
    prop BookSummary string {
        get { return bookSummary }
        private set { SetProperty(ref bookSummary, value, "BookSummary") }
    }

    private var sourcePath string = ""
    /// The opened audiobook file or music folder.
    prop SourcePath string {
        get { return sourcePath }
        private set { SetProperty(ref sourcePath, value, "SourcePath") }
    }

    private var coverBytes []uint8 = Array.Empty[uint8]()
    /// The encoded cover image (JPEG, PNG or BMP); empty when there is none.
    prop CoverBytes []uint8 {
        get { return coverBytes }
        private set {
            coverBytes = value
            CoverVersion = CoverVersion + 1
            OnPropertyChanged("CoverBytes")
        }
    }

    private var coverVersion int32 = 0
    /// Increases every time the cover changes, so a view can decode it once per change.
    prop CoverVersion int32 {
        get { return coverVersion }
        private set { SetProperty(ref coverVersion, value, "CoverVersion") }
    }

    let Tracks ObservableCollection[TrackItemViewModel] = ObservableCollection[TrackItemViewModel]()

    private var selectedSummary string = ""
    prop SelectedSummary string {
        get { return selectedSummary }
        private set { SetProperty(ref selectedSummary, value, "SelectedSummary") }
    }

    private var problemsText string = ""
    /// Why the current selection cannot be uploaded (Yoto's limits); empty when it can.
    prop ProblemsText string {
        get { return problemsText }
        private set {
            if SetProperty(ref problemsText, value, "ProblemsText") {
                RefreshDerived()
            }
        }
    }

    // ---- work in progress ---------------------------------------------------------------

    private var isBusy bool = false
    prop IsBusy bool {
        get { return isBusy }
        private set {
            if SetProperty(ref isBusy, value, "IsBusy") {
                RefreshDerived()
            }
        }
    }

    private var isUploading bool = false
    /// True while an upload runs; Progress is meaningful only then.
    prop IsUploading bool {
        get { return isUploading }
        private set { SetProperty(ref isUploading, value, "IsUploading") }
    }

    private var busyTitle string = ""
    /// What the busy work is, in a few words ("Uploading", "Signing in", "Opening").
    prop BusyTitle string {
        get { return busyTitle }
        private set { SetProperty(ref busyTitle, value, "BusyTitle") }
    }

    private var statusText string = ""
    prop StatusText string {
        get { return statusText }
        private set { SetProperty(ref statusText, value, "StatusText") }
    }

    private var errorText string = ""
    prop ErrorText string {
        get { return errorText }
        private set {
            if SetProperty(ref errorText, value, "ErrorText") {
                RefreshDerived()
            }
        }
    }

    private var progress float64 = 0.0
    /// Upload progress from 0 to 1, weighted by audio size.
    prop Progress float64 {
        get { return progress }
        private set { SetProperty(ref progress, value, "Progress") }
    }

    private var resultUrl string = ""
    prop ResultUrl string {
        get { return resultUrl }
        private set {
            if SetProperty(ref resultUrl, value, "ResultUrl") {
                RefreshDerived()
            }
        }
    }

    prop HasError bool -> errorText.Length > 0
    prop HasResult bool -> resultUrl.Length > 0
    prop AccountText string -> if IsSignedIn { "Signed in to Yoto" } else { "Not signed in" }
    prop CanUpload bool -> HasProject && IsSignedIn && !IsBusy && !HasProblems
    prop HasProblems bool -> problemsText.Length > 0
    prop IsMusic bool -> project != nil && !project!!.IsAudiobook
    prop CanSignIn bool -> !IsSignedIn && !IsBusy
    prop CanOpenBook bool -> !IsBusy
    prop CanCancel bool -> IsBusy && cts != nil

    /// Raises change notifications for the derived properties above.
    private func RefreshDerived() {
        OnPropertyChanged("HasError")
        OnPropertyChanged("HasResult")
        OnPropertyChanged("AccountText")
        OnPropertyChanged("CanUpload")
        OnPropertyChanged("CanSignIn")
        OnPropertyChanged("CanOpenBook")
        OnPropertyChanged("CanCancel")
        OnPropertyChanged("HasProblems")
        OnPropertyChanged("IsMusic")
    }

    // ---- startup ----------------------------------------------------------------------

    async func InitializeAsync() {
        try {
            await InitializeCoreAsync()
        } catch (e Exception) {
            ErrorText = "Startup problem: ${e.Message}"
        }
    }

    private async func InitializeCoreAsync() {
        settings = await settingsStore.LoadAsync()
        OnPropertyChanged("ThemePreference")
        let choice = await tokenStoreFactory(appData)
        StoreDescription = choice.Description
        StoreIsPlainFile = !choice.IsOsBacked
        session = YotoSession(choice, http)
        ClientId = settings.ClientId ?? ""
        await ConfigureSessionAsync()
        RefreshDerived()
        if let path = StartupPath {
            await OpenPathAsync(path)
        }
    }

    /// The client ID in effect: Settings override, then the environment variable, then the built-in ID.
    private func ResolveClientId() ResolvedClientId {
        return YotoClientIds.Resolve(settings.ClientId, getEnvironment(YotoClientIds.EnvironmentVariable))
    }

    private async func ConfigureSessionAsync() {
        guard let s = session else {
            return
        }
        let resolved = ResolveClientId()
        s.Configure(resolved.ClientId)
        ClientSourceText = switch resolved.Source {
            case ClientIdSource.Settings: "a custom client ID from Settings"
            case ClientIdSource.Environment: "the ${YotoClientIds.EnvironmentVariable} environment variable"
            default: "Waikiki's built-in client ID"
        }
        try {
            IsSignedIn = await s.HasSessionAsync()
        } catch (e Exception) {
            // An unreadable store (e.g. keychain access denied) just means "not signed in".
            IsSignedIn = false
            ErrorText = "Could not read the saved Yoto session: ${e.Message}"
        }
    }

    /// Re-reads whether a Yoto login is saved (after something outside the app changed the store).
    async func RefreshSessionAsync() {
        await ConfigureSessionAsync()
        RefreshDerived()
    }

    private async func SaveSettingsQuietlyAsync() {
        try {
            await settingsStore.SaveAsync(settings)
        } catch (e Exception) {
            Console.Error.WriteLine("Could not save settings: " + e.Message)
        }
    }

    // ---- settings commands -----------------------------------------------------------------

    /// Saves the optional custom client ID. A different client invalidates the saved login, so that is cleared.
    async func SaveClientIdAsync() {
        guard let s = session else {
            return
        }
        let before = ResolveClientId().ClientId
        let typed = ClientId.Trim()
        settings.ClientId = if typed.Length == 0 { nil } else { typed }
        await settingsStore.SaveAsync(settings)
        ErrorText = ""
        if ResolveClientId().ClientId != before {
            await s.SignOutAsync()
            IsSignedIn = false
            StatusText = "Client ID changed. Sign in to Yoto again."
        }
        await ConfigureSessionAsync()
        IsSettingsOpen = false
        RefreshDerived()
    }

    async func UseDefaultClientIdAsync() {
        ClientId = ""
        await SaveClientIdAsync()
    }

    func ToggleSettings() {
        IsSettingsOpen = !IsSettingsOpen
    }

    // ---- sign-in -----------------------------------------------------------------------

    async func SignInAsync() {
        guard let s = session else {
            return
        }
        if !s.IsConfigured {
            IsSettingsOpen = true
            return
        }
        if IsBusy {
            return
        }
        ErrorText = ""
        ResultUrl = ""
        BusyTitle = "Signing in"
        IsSigningIn = true
        StatusText = "Waiting for you to sign in in your browser..."
        let source = CancellationTokenSource(TimeSpan.FromMinutes(5.0))
        cts = source
        IsBusy = true
        // The catch blocks fall through (no return/throw), so the finally below always runs (gsharp#6476).
        try {
            await s.SignInAsync((url string) -> openUrl(url), source.Token)
            IsSignedIn = true
            StatusText = "Signed in."
        } catch (e OperationCanceledException) {
            StatusText = "Sign-in timed out or was canceled."
            ErrorText = ClientHint
        } catch (e YotoAuthException) {
            ErrorText = if e.IsClientRejected { ClientRejectedMessage() } else { "Sign-in failed: ${e.Message}. ${ClientHint}" }
            IsSettingsOpen = e.IsClientRejected
            StatusText = ""
        } catch (e Exception) {
            ErrorText = "Sign-in failed: ${e.Message}"
            StatusText = ""
        } finally {
            cts = nil
            IsSigningIn = false
            BusyTitle = ""
            IsBusy = false
            RefreshDerived()
        }
    }

    async func SignOutAsync() {
        guard let s = session else {
            return
        }
        await s.SignOutAsync()
        IsSignedIn = false
        ResultUrl = ""
        StatusText = "Signed out."
        RefreshDerived()
    }

    // ---- opening a book or folder ---------------------------------------------------------

    /// Opens a dropped or command-line path: a folder as music, anything else as an audiobook.
    async func OpenPathAsync(path string) {
        if Directory.Exists(path) {
            await OpenMusicFolderAsync(path)
        } else {
            await OpenBookAsync(path)
        }
    }

    /// Opens an audiobook file and shows its chapters and cover for review.
    async func OpenBookAsync(path string) {
        await OpenProjectAsync("Reading ${Path.GetFileName(path)}...", () -> PlaylistProject.OpenAudiobook(path, SplitOptions()), path)
    }

    /// Opens a folder of music files and shows its tracks and cover for review.
    async func OpenMusicFolderAsync(path string) {
        await OpenProjectAsync(
            "Reading ${Path.GetFileName(path.TrimEnd(Path.DirectorySeparatorChar))}...",
            () -> PlaylistProject.OpenMusicFolder(path),
            path
        )
    }

    /// Builds a project off the UI thread and shows it. `path` is remembered as the last folder.
    async func OpenProjectAsync(status string, create Func[PlaylistProject], path string) {
        if IsBusy {
            return
        }
        ErrorText = ""
        ResultUrl = ""
        BusyTitle = "Opening"
        StatusText = status
        IsBusy = true
        var opened PlaylistProject? = nil
        // Fall-through catch with no finally: the code after it always runs (gsharp#6476).
        try {
            opened = await Task.Run[PlaylistProject](create)
        } catch (e Exception) {
            ErrorText = "Could not open that: ${e.Message}"
        }
        if let p = opened {
            Show(p, path)
        }
        StatusText = ""
        BusyTitle = ""
        IsBusy = false
        RefreshDerived()
        if opened != nil {
            settings.LastFolder = if Directory.Exists(path) { path } else { Path.GetDirectoryName(path) }
            await SaveSettingsQuietlyAsync()
        }
    }

    private func Show(opened PlaylistProject, path string) {
        project = opened
        CardTitle = opened.CardTitle
        SourcePath = path
        Tracks.Clear()
        var number = 1
        for t in opened.Tracks {
            Tracks.Add(TrackItemViewModel(number, t, !opened.IsAudiobook))
            number++
        }
        CoverBytes = if let c = opened.Cover { c.Data } else { Array.Empty[uint8]() }
        let artist = opened.Artist
        let known = opened.KnownDuration
        let parts = List[string]()
        if let a = artist {
            parts.Add(a)
        }
        if let k = known {
            parts.Add(Formatting.Duration(k))
        }
        parts.Add("${opened.Tracks.Count} tracks")
        var summary = string.Join(" · ", parts)
        if opened.IsAudiobook && opened.AudiobookInfo != nil && !opened.AudiobookInfo!!.HasEmbeddedChapters {
            summary = summary + " (no chapters found; split by length)"
        }
        if !opened.IsAudiobook && known == nil {
            summary = summary + " (Yoto shows exact lengths after upload)"
        }
        BookSummary = summary
        HasProject = true
        UpdateSelectedSummary()
    }

    /// Replaces the cover with an image chosen by the user.
    func SetCoverFromFile(path string) {
        guard let p = project else {
            return
        }
        try {
            let cover = CoverFile.Load(path)
            p.Cover = cover
            CoverBytes = cover.Data
            ErrorText = ""
        } catch (e Exception) {
            ErrorText = "Could not use that image: ${e.Message}"
        }
        RefreshDerived()
    }

    // ---- track list ------------------------------------------------------------------------

    /// Moves a music track up (-1) or down (+1) in the card's order.
    func MoveTrack(item TrackItemViewModel, delta int32) {
        let from = Tracks.IndexOf(item)
        let to = from + delta
        if from < 0 || to < 0 || to >= Tracks.Count {
            return
        }
        Tracks.Move(from, to)
        var number = 1
        for t in Tracks {
            t.Number = number
            number++
        }
    }

    /// Includes or leaves out a track, then refreshes the summary and limit warnings.
    func SetTrackIncluded(item TrackItemViewModel, included bool) {
        item.IsIncluded = included
        UpdateSelectedSummary()
    }

    /// Recomputes the selection summary and the limit warnings.
    func UpdateSelectedSummary() {
        guard let p = project else {
            return
        }
        var count = 0
        var seconds = 0.0
        var unknown = false
        for t in Tracks {
            t.Commit()
            if t.IsIncluded {
                count++
                if let d = t.Track.Duration {
                    seconds = seconds + d.TotalSeconds
                } else {
                    unknown = true
                }
            }
        }
        let length = if unknown { "" } else { " · ${Formatting.Duration(TimeSpan.FromSeconds(seconds))}" }
        SelectedSummary = "${count} of ${Tracks.Count} tracks selected${length}"
        ProblemsText = string.Join(" ", p.Problems())
        RefreshDerived()
    }

    // ---- upload ------------------------------------------------------------------------------

    async func UploadAsync() {
        guard let s = session else {
            return
        }
        guard let p = project else {
            return
        }
        if IsBusy {
            return
        }
        if !IsSignedIn {
            ErrorText = "Sign in to Yoto first."
            return
        }
        // The review list is the source of truth for titles, inclusion and order.
        p.Tracks.Clear()
        for t in Tracks {
            t.Commit()
            p.Tracks.Add(t.Track)
        }
        p.CardTitle = if string.IsNullOrWhiteSpace(CardTitle) { p.CardTitle } else { CardTitle.Trim() }
        ErrorText = ""
        ResultUrl = ""
        Progress = 0.0
        BusyTitle = "Uploading"
        StatusText = "Starting..."
        let source = CancellationTokenSource()
        cts = source
        IsUploading = true
        IsBusy = true
        // The catch blocks fall through (no return/throw), so the finally below always runs (gsharp#6476).
        try {
            if p.IconMediaId == nil {
                try {
                    p.IconMediaId = IconCatalog.PickDefault(await s.GetPublicIconsAsync(source.Token), p.IconTags)
                } catch (e HttpRequestException) {
                    // Cards still work without an icon pick; Yoto shows its default.
                    p.IconMediaId = nil
                }
            }
            let job = UploadJob(s.Client, JobStateStore(AppPaths.JobsDirectory(appData)), Path.Combine(Path.GetTempPath(), "Waikiki"))
            // Reports arrive on worker threads; hand them to the UI thread explicitly.
            let reporter = UiProgress[JobProgress]((a Action) -> PostToUi(a), (r JobProgress) -> {
                Progress = r.Fraction
                StatusText = r.Message
            })
            let cardId = await job.RunAsync(p, reporter, source.Token)
            ResultUrl = "https://my.yotoplay.com/card/${cardId}/edit"
            StatusText = "Done. Your card is on your Yoto account."
        } catch (e OperationCanceledException) {
            StatusText = "Canceled. Finished tracks are kept; press Upload to resume."
        } catch (e YotoAuthException) {
            IsSignedIn = false
            ErrorText = if e.IsClientRejected {
                ClientRejectedMessage()
            } else {
                "Your Yoto session expired. Sign in again, then press Upload to resume."
            }
            IsSettingsOpen = e.IsClientRejected
            StatusText = ""
        } catch (e YotoTranscodeException) {
            ErrorText = "Yoto could not process one of the tracks: ${e.Message}"
            StatusText = ""
        } catch (e Exception) {
            ErrorText = "Upload failed: ${e.Message}. Press Upload to resume."
            StatusText = ""
        } finally {
            cts = nil
            IsUploading = false
            BusyTitle = ""
            IsBusy = false
            RefreshDerived()
        }
    }

    /// Cancels the sign-in wait or the upload.
    func Cancel() {
        cts?.Cancel()
    }

    func OpenCard() {
        if ResultUrl.Length > 0 {
            openUrl(ResultUrl)
        }
    }

    func DismissError() {
        ErrorText = ""
    }

    /// Sets the transient work state directly. Only for UI snapshots and tests: it starts no work.
    func ShowPreviewState(busyTitle string, isUploading bool, progress float64, status string, error string, resultUrl string) {
        BusyTitle = busyTitle
        IsUploading = isUploading
        Progress = progress
        StatusText = status
        ErrorText = error
        ResultUrl = resultUrl
        IsBusy = busyTitle.Length > 0
        RefreshDerived()
    }

    /// Shows an already-built project (UI snapshots and tests).
    func ShowProject(opened PlaylistProject, path string) {
        Show(opened, path)
        RefreshDerived()
    }

    private const ClientHint string = "If the Yoto sign-in page showed an error about the app, the built-in Yoto app registration may have been revoked. You can use your own in Settings."

    private func ClientRejectedMessage() string {
        return "Yoto rejected the client ID in use (${ClientSourceText}). Waikiki's built-in registration may have been revoked or changed. " +
            "Register your own app at dashboard.yoto.dev and enter its client ID in Settings."
    }
}
