package Waikiki.App

import Goo
import Goo.Embedding
import System
import System.Globalization
import System.IO
import Waikiki.Core
import Waikiki.Core.Storage
import Waikiki.Presentation

/// Waikiki's entry point: command-line modes first, then the Goo window.
func Main(args []string) int32 {
    if Array.IndexOf(args, "--smoke-test") >= 0 {
        return SmokeTest.Run()
    }
    CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture
    Application.Configure("Waikiki", Shell.VersionText(), "com.davidobando.waikiki")
    let fonts = Fonts.Register()
    let snapshotDir = Environment.GetEnvironmentVariable("WAIKIKI_UI_SNAPSHOT_DIR")
    var vm MainViewModel
    var savedTheme = "system"
    var savedAccent string? = nil
    if snapshotDir != nil {
        // Review snapshots: a temporary data folder and fixture services only (see Snapshots.gs).
        vm = Snapshots.CreateViewModel()
    } else {
        vm = MainViewModel(MainViewModelOptions())
        // A book or folder on the command line opens straight away.
        if args.Length > 0 && !args[0].StartsWith("--") {
            vm.StartupPath = args[0]
        }
        // Read the theme before the window opens, so the first frame is already right.
        let settings = AppSettingsStore(AppPaths.SettingsFile(vm.DataDirectory)).LoadAsync().GetAwaiter().GetResult()
        savedTheme = settings.Theme
        savedAccent = settings.Accent
    }
    let shell = Shell(vm, fonts, savedTheme, savedAccent)
    let window = Window{
        Title: "Waikiki",
        Size: LayoutSize(1040.0, 720.0),
        MinSize: LayoutSize(760.0, 560.0),
        Theme: Palettes.BuildTheme(Palettes.Deck(false), fonts),
        Root: shell,
    }
    if let icon = LoadIcon() {
        window.Icon = icon
    }
    window.OnClosing = () -> shell.OnWindowClosing()
    if Environment.GetEnvironmentVariable("WAIKIKI_GOO_A11Y") != "0" && NativeAccessibilityAdapter.IsAvailable {
        window.AccessibilityAdapter = NativeAccessibilityAdapter()
    }
    Application.Run(window)
    return 0
}

/// The window icon (Resources/waikiki.png next to the executable); nil when it cannot be read.
func LoadIcon() ImageSource? {
    let path = Path.Combine(AppContext.BaseDirectory, "Resources", "waikiki.png")
    if !File.Exists(path) {
        return nil
    }
    var icon ImageSource? = nil
    try {
        icon = ImageSource.Load(path, nil, System.Threading.CancellationToken.None)
    } catch (e Exception) {
        Console.Error.WriteLine("Window icon not loaded: " + e.Message)
    }
    return icon
}

class SmokeTest {
    shared {
        /// Exercises the non-UI startup path (settings, token store selection) in a throwaway directory.
        /// Runs before any Goo code, so it needs no display.
        func Run() int32 {
            let directory = Path.Combine(Path.GetTempPath(), "waikiki-app-smoke-" + Guid.NewGuid().ToString("N"))
            try {
                let settings = AppSettingsStore(AppPaths.SettingsFile(directory)).LoadAsync().GetAwaiter().GetResult()
                let choice = TokenStoreFactory.CreateAsync(directory, ProcessCommandRunner()).GetAwaiter().GetResult()
                Console.WriteLine("store: ${choice.Description}")
                return if settings.ClientId == nil && settings.Theme == "system" { 0 } else { 1 }
            } finally {
                if Directory.Exists(directory) {
                    Directory.Delete(directory, true)
                }
            }
        }
    }
}
