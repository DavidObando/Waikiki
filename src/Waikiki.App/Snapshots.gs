package Waikiki.App

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Net.Http
import System.Threading
import System.Threading.Tasks
import Waikiki.Core
import Waikiki.Core.Storage
import Waikiki.Mp4
import Waikiki.Presentation
import Waikiki.Yoto

/// Fails every request: snapshot mode never reaches Yoto.
class OfflineHandler : HttpMessageHandler {
    protected override func SendAsync(request HttpRequestMessage, ct CancellationToken) Task[HttpResponseMessage] {
        return Task.FromException[HttpResponseMessage](HttpRequestException("offline (UI snapshot mode)"))
    }
}

/// A sample track: size and length only. Snapshot mode never uploads, so it has no audio.
class FixtureTrack : ITrackSource {
    private let key string
    private let bytes int64
    private let duration TimeSpan?

    init(key string, bytes int64, duration TimeSpan?) {
        this.key = key
        this.bytes = bytes
        this.duration = duration
    }

    prop Key string -> key
    prop AudioBytes int64 -> bytes
    prop Duration TimeSpan? -> duration

    func PrepareAsync(tempDirectory string, cancellationToken CancellationToken) Task[PreparedAudio] {
        throw InvalidOperationException("Sample tracks cannot be uploaded.")
    }
}

/// Developer aid (WAIKIKI_UI_SNAPSHOT_DIR=<dir>): renders every screen in Deck, Daylight and both
/// high-contrast variants to PNG through Goo's own window capture, then quits. Everything runs against
/// fixture data in a temporary data folder, with an in-memory token store, an offline HTTP client and
/// no browser: the real settings, login, Yoto account and media are never touched.
class Snapshots {
    shared {
        private var dataDir string = ""
        private var tokens MemoryTokenStore = MemoryTokenStore()

        func CreateViewModel() MainViewModel {
            dataDir = Path.Combine(Path.GetTempPath(), "waikiki-snapshot-" + Guid.NewGuid().ToString("N"))
            Directory.CreateDirectory(dataDir)
            let store = tokens
            let options = MainViewModelOptions()
            options.DataDirectory = dataDir
            options.TokenStoreFactory = (d string) -> Task.FromResult(TokenStoreChoice(store, "macOS Keychain", true))
            options.Http = HttpClient(OfflineHandler())
            options.OpenUrl = (url string) -> Console.WriteLine("(snapshot) would open " + url)
            options.GetEnvironment = (name string) -> nil
            return MainViewModel(options)
        }

        /// Pretend a login was saved (in memory only).
        func SignIn() Task -> tokens.SaveAsync(TokenSet("sample", "sample", DateTimeOffset.UtcNow.AddHours(1.0)))

        func Cleanup() {
            try {
                if dataDir.Length > 0 && Directory.Exists(dataDir) {
                    Directory.Delete(dataDir, true)
                }
            } catch (e Exception) {
                Console.Error.WriteLine("Could not delete " + dataDir + ": " + e.Message)
            }
        }

        private func Minutes(m int32, s int32) TimeSpan? -> TimeSpan.FromSeconds(float64(m * 60 + s))

        /// A sample audiobook: credits left out, a generated cover.
        func Audiobook() PlaylistProject {
            let titles = []string{
                "Opening Credits", "1. The Harbour at Dawn", "2. Keale's Lantern", "3. A Gull Named Pono",
                "4. The Storm Comes In", "5. Counting Waves", "6. The Lighthouse Keeper", "7. Night Fishing",
                "8. Lost Oar, Found Friend", "9. Trade Winds", "10. Home Before Supper", "End Credits",
            }
            let lengths = []int32{48, 1312, 1104, 987, 1420, 1205, 1530, 1188, 1012, 1266, 1349, 61}
            let tracks = List[PlannedTrack]()
            for i in 0 ... titles.Length {
                let t = PlannedTrack(FixtureTrack("book-${i}", int64(lengths[i]) * 16000L, Minutes(0, lengths[i])), titles[i])
                t.IsIncluded = i != 0 && i != titles.Length - 1
                tracks.Add(t)
            }
            let project = PlaylistProject(PlaylistKind.Audiobook, "~/Audiobooks/The Little Lighthouse.m4b", "sample-book", tracks)
            project.CardTitle = "The Little Lighthouse"
            project.Artist = "Mara Keale"
            project.Cover = CoverArt(CoverFormat.Png, CoverPng())
            return project
        }

        /// A sample music folder: one song too large for Yoto, one of unknown length, no cover.
        func Music() PlaylistProject {
            let titles = []string{
                "Morning Tide", "Sandcastle Song", "Pineapple Parade", "The Turtle Waltz", "Ukulele Rain",
                "Coconut Drum", "Rainbow Over Diamond Head", "Sleepy Surf (Extended Mix)", "Goodnight, Moon Jelly",
            }
            let tracks = List[PlannedTrack]()
            for i in 0 ... titles.Length {
                let bytes = if i == 7 { 118L * 1024L * 1024L } else { int64(2800000 + i * 310000) }
                let length TimeSpan? = if i == 4 { nil } else { Minutes(2, 10 + i * 13) }
                tracks.Add(PlannedTrack(FixtureTrack("song-${i}", bytes, length), titles[i]))
            }
            let project = PlaylistProject(PlaylistKind.Music, "~/Music/Beach Songs", "sample-music", tracks)
            project.CardTitle = "Beach Songs"
            project.Artist = "The Kahala Kids"
            return project
        }

        /// A 384×384 sunset-over-the-sea cover, drawn in code and encoded as PNG.
        func CoverPng() []uint8 {
            let size = 384
            let px = [size * size * 4]uint8
            for y in 0 ... size {
                for x in 0 ... size {
                    let fy = float64(y) / float64(size)
                    var r = 0.0
                    var g = 0.0
                    var b = 0.0
                    if fy < 0.62 {
                        // Sky: warm amber at the horizon to deep dusk at the top.
                        let t = fy / 0.62
                        r = 40.0 + t * 205.0
                        g = 30.0 + t * 120.0
                        b = 70.0 - t * 30.0
                        // Sun.
                        let dx = float64(x) - 192.0
                        let dy = float64(y) - 214.0
                        if dx * dx + dy * dy < 62.0 * 62.0 {
                            r = 255.0
                            g = 214.0
                            b = 120.0
                        }
                    } else {
                        // Sea: teal bands with a sun glint in the middle.
                        let band = (y / 9) % 2
                        r = 18.0 + float64(band) * 10.0
                        g = 78.0 + float64(band) * 18.0
                        b = 96.0 + float64(band) * 16.0
                        let glint = Math.Abs(float64(x) - 192.0) < (70.0 - (fy - 0.62) * 150.0) && band == 0
                        if glint {
                            r = 250.0
                            g = 190.0
                            b = 110.0
                        }
                    }
                    let o = (y * size + x) * 4
                    px[o] = uint8(Math.Clamp(r, 0.0, 255.0))
                    px[o + 1] = uint8(Math.Clamp(g, 0.0, 255.0))
                    px[o + 2] = uint8(Math.Clamp(b, 0.0, 255.0))
                    px[o + 3] = 255u8
                }
            }
            using let image = ImageSource(size, size, px)
            using let ms = MemoryStream()
            image.SavePng(ms)
            return ms.ToArray()
        }
    }
}

partial class Shell {
    /// Renders every screen in every theme variant to `dir`, then quits.
    private async func SnapshotAsync(dir string) {
        Directory.CreateDirectory(dir)
        await vm.InitializeAsync()
        let variants = []string{"deck", "daylight", "deck-hc", "daylight-hc"}
        var first = true
        for v in variants {
            forceContrast = v.EndsWith("-hc")
            SetTheme(if v.StartsWith("daylight") { ThemeChoice.Daylight } else { ThemeChoice.Deck }, false)
            if first {
                // Signed out, nothing open: what a new user sees first.
                await CaptureAsync(dir, v + "-start-signed-out")
                await Snapshots.SignIn()
                await vm.RefreshSessionAsync()
                first = false
            }
            await CaptureAsync(dir, v + "-start")
            dropHover = true
            await CaptureAsync(dir, v + "-start-drop")
            dropHover = false

            vm.IsSettingsOpen = true
            await CaptureAsync(dir, v + "-settings")
            vm.IsSettingsOpen = false

            vm.ShowProject(Snapshots.Audiobook(), "~/Audiobooks/The Little Lighthouse.m4b")
            await CaptureAsync(dir, v + "-review-audiobook")
            // Keyboard focus on a track title, to check the focus frame.
            focusTrack = 2
            Rebuild()
            await Task.Delay(100)
            let _ = focusHandle.Focus()
            await CaptureAsync(dir, v + "-review-focus")
            focusTrack = -1
            vm.ShowPreviewState("Uploading", true, 0.46, "Uploading chapter 6 of 10: The Lighthouse Keeper", "", "")
            await CaptureAsync(dir, v + "-uploading")
            quitOpen = true
            await CaptureAsync(dir, v + "-quit-dialog")
            quitOpen = false
            vm.ShowPreviewState("", false, 1.0, "Done. Your card is on your Yoto account.", "", "https://my.yotoplay.com/card/sample/edit")
            await CaptureAsync(dir, v + "-done")
            vm.ShowPreviewState("", false, 0.0, "", "Upload failed: The connection was reset. Press Upload to resume.", "")
            await CaptureAsync(dir, v + "-error")
            vm.ShowPreviewState("Signing in", false, 0.0, "Waiting for you to sign in in your browser...", "", "")
            await CaptureAsync(dir, v + "-signing-in")
            vm.ShowPreviewState("", false, 0.0, "", "", "")

            vm.ShowProject(Snapshots.Music(), "~/Music/Beach Songs")
            await CaptureAsync(dir, v + "-review-music")

            aboutOpen = true
            await CaptureAsync(dir, v + "-about")
            aboutOpen = false
        }
        // The smallest window, to check nothing clips.
        forceContrast = false
        SetTheme(ThemeChoice.Deck, false)
        if let w = window {
            w.Size = LayoutSize(760.0, 560.0)
            vm.ShowProject(Snapshots.Audiobook(), "~/Audiobooks/The Little Lighthouse.m4b")
            await CaptureAsync(dir, "deck-review-min-size")
            w.Size = LayoutSize(1040.0, 720.0)
        }
        // New Evangelion theme presets.
        for extra in []ThemeChoice{ThemeChoice.Unit01, ThemeChoice.Unit02, ThemeChoice.Mono} {
            SetTheme(extra, false)
            vm.ShowProject(Snapshots.Audiobook(), "~/Audiobooks/The Little Lighthouse.m4b")
            await CaptureAsync(dir, ThemeName(extra) + "-review-audiobook")
        }
        // The accent is one token: a sample with a different accent.
        SetTheme(ThemeChoice.Deck, false)
        accent = Palettes.ParseAccent("#3FB8C9")
        ApplyTheme()
        await CaptureAsync(dir, "deck-accent-sample")
        accent = nil
        ApplyTheme()
        Snapshots.Cleanup()
        Console.WriteLine("Snapshots written to " + dir)
        closeApproved = true
        window?.RequestClose()
    }

    private async func CaptureAsync(dir string, name string) {
        guard let w = window else {
            return
        }
        Rebuild()
        await Task.Delay(400)
        try {
            using let cts = CancellationTokenSource(800)
            let _ = await w.NextPresentationAsync(cts.Token)
        } catch (OperationCanceledException) {
        }
        let result = await w.CaptureAsync()
        if result.IsSuccess {
            if let cap = result.Capture {
                cap.SavePng(Path.Combine(dir, name + ".png"))
                Console.WriteLine("snapshot " + name)
            }
        } else {
            Console.Error.WriteLine("Capture failed for ${name}: ${result.Status} ${result.Error}")
        }
    }
}
