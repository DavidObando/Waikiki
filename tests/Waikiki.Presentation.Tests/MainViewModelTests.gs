package Waikiki.Presentation.Tests

import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Threading
import System.Threading.Tasks
import Waikiki.Core
import Waikiki.Presentation
import Waikiki.Yoto
import Xunit

class MainViewModelTests {
    shared {
        /// Polls the settings file until it holds `expected` (background saves), or gives up after ~2 s.
        private async func SavedThemeAsync(env TestEnv, expected string) Task[string] {
            let file = AppPaths.SettingsFile(env.Dir)
            var saved = ""
            for i in 0 ... 100 {
                saved = (await AppSettingsStore(file).LoadAsync()).Theme
                if saved == expected {
                    break
                }
                await Task.Delay(20)
            }
            return saved
        }
    }

    @Fact
    async func Starts_Signed_Out_With_The_Built_In_Client() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        Assert.False(env.Vm.IsSignedIn)
        Assert.True(env.Vm.CanSignIn)
        Assert.Equal("Not signed in", env.Vm.AccountText)
        Assert.Equal("Waikiki's built-in client ID", env.Vm.ClientSourceText)
        Assert.Equal("test store", env.Vm.StoreDescription)
        Assert.False(env.Vm.StoreIsPlainFile)
        Assert.Equal("system", env.Vm.ThemePreference)
        Assert.False(env.Vm.HasError)
        Assert.Equal(0, env.Handler.Requests)
    }

    @Fact
    async func A_Saved_Login_Means_Signed_In() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        Assert.True(env.Vm.IsSignedIn)
        Assert.False(env.Vm.CanSignIn)
        Assert.Equal("Signed in to Yoto", env.Vm.AccountText)
    }

    @Fact
    async func Environment_Client_Id_Is_Reported_As_The_Source() {
        using let env = TestEnv()
        env.Env[YotoClientIds.EnvironmentVariable] = "env-client"
        await env.Vm.InitializeAsync()
        Assert.Contains(YotoClientIds.EnvironmentVariable, env.Vm.ClientSourceText)
    }

    @Fact
    async func Saving_A_Different_Client_Id_Signs_Out_And_Closes_Settings() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        env.Vm.ToggleSettings()
        Assert.True(env.Vm.IsSettingsOpen)
        env.Vm.ClientId = "  my-own-client  "
        await env.Vm.SaveClientIdAsync()
        Assert.False(env.Vm.IsSignedIn)
        Assert.False(env.Vm.IsSettingsOpen)
        Assert.Null(await env.Store.LoadAsync())
        Assert.Equal("Client ID changed. Sign in to Yoto again.", env.Vm.StatusText)
        Assert.Equal("a custom client ID from Settings", env.Vm.ClientSourceText)
        // Persisted (trimmed) for the next start.
        let settings = await AppSettingsStore(AppPaths.SettingsFile(env.Dir)).LoadAsync()
        Assert.Equal("my-own-client", settings.ClientId)

        await env.Vm.UseDefaultClientIdAsync()
        Assert.Equal("", env.Vm.ClientId)
        Assert.Equal("Waikiki's built-in client ID", env.Vm.ClientSourceText)
    }

    @Fact
    async func Saving_The_Same_Client_Id_Keeps_The_Login() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        await env.Vm.SaveClientIdAsync()
        Assert.True(env.Vm.IsSignedIn)
        Assert.NotNull(await env.Store.LoadAsync())
    }

    @Fact
    async func Theme_Preference_Is_Normalized_And_Saved() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        env.Vm.ThemePreference = "daylight"
        Assert.Equal("daylight", env.Vm.ThemePreference)
        Assert.Contains("ThemePreference", env.ChangedNames)
        // The save runs in the background; wait for it.
        Assert.Equal("daylight", await SavedThemeAsync(env, "daylight"))
        env.Vm.ThemePreference = "sparkly"
        Assert.Equal("system", env.Vm.ThemePreference)
        Assert.Equal("system", await SavedThemeAsync(env, "system"))
    }

    @Fact
    async func Opening_A_Music_Folder_Lists_Tracks_And_Remembers_The_Folder() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        let folder = env.MusicFolder(3)
        await env.Vm.OpenPathAsync(folder)
        Assert.False(env.Vm.HasError, env.Vm.ErrorText)
        Assert.True(env.Vm.HasProject)
        Assert.True(env.Vm.IsMusic)
        Assert.False(env.Vm.IsBusy)
        Assert.Equal(folder, env.Vm.SourcePath)
        Assert.Equal("music", env.Vm.CardTitle)
        Assert.Equal(3, env.Vm.Tracks.Count)
        Assert.All(env.Vm.Tracks, (t TrackItemViewModel) -> Assert.True(t.CanReorder))
        Assert.StartsWith("3 of 3 tracks selected", env.Vm.SelectedSummary)
        Assert.Contains("3 tracks", env.Vm.BookSummary)
        Assert.Equal(0, env.Vm.CoverBytes.Length)
        Assert.Equal(folder, env.Vm.LastFolder)
        // Signed out: the review is shown but upload is not possible yet.
        Assert.False(env.Vm.CanUpload)
    }

    @Fact
    async func Moving_And_Excluding_Tracks_Updates_Numbers_Summary_And_Problems() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        await env.Vm.OpenMusicFolderAsync(env.MusicFolder(3))
        Assert.True(env.Vm.CanUpload)

        let first = env.Vm.Tracks[0]
        env.Vm.MoveTrack(first, 1)
        Assert.Same(first, env.Vm.Tracks[1])
        Assert.Equal([]int32{1, 2, 3}, env.Vm.Tracks.Select((t TrackItemViewModel) -> t.Number).ToArray())
        // Out of range: nothing happens.
        env.Vm.MoveTrack(env.Vm.Tracks[0], -1)
        Assert.Same(first, env.Vm.Tracks[1])

        env.Vm.SetTrackIncluded(env.Vm.Tracks[0], false)
        Assert.StartsWith("2 of 3 tracks selected", env.Vm.SelectedSummary)
        Assert.True(env.Vm.CanUpload)

        for t in env.Vm.Tracks.ToList() {
            env.Vm.SetTrackIncluded(t, false)
        }
        Assert.True(env.Vm.HasProblems)
        Assert.Contains("Select at least one track.", env.Vm.ProblemsText)
        Assert.False(env.Vm.CanUpload)
    }

    @Fact
    async func An_Unreadable_Book_Shows_An_Error_And_Leaves_The_App_Idle() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        let bogus = Path.Combine(env.Dir, "not-a-book.m4b")
        File.WriteAllText(bogus, "this is not an mp4")
        await env.Vm.OpenPathAsync(bogus)
        Assert.True(env.Vm.HasError)
        Assert.StartsWith("Could not open that", env.Vm.ErrorText)
        Assert.False(env.Vm.IsBusy)
        Assert.True(env.Vm.CanOpenBook)
        Assert.False(env.Vm.HasProject)
        Assert.Equal("", env.Vm.StatusText)
        env.Vm.DismissError()
        Assert.False(env.Vm.HasError)
    }

    @Fact
    async func Upload_While_Signed_Out_Asks_To_Sign_In_And_Sends_Nothing() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        await env.Vm.OpenMusicFolderAsync(env.MusicFolder(1))
        await env.Vm.UploadAsync()
        Assert.Equal("Sign in to Yoto first.", env.Vm.ErrorText)
        Assert.False(env.Vm.IsBusy)
        Assert.Equal(0, env.Handler.Requests)
    }

    @Fact
    async func A_Failed_Upload_Ends_Idle_With_A_Resume_Hint() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        await env.Vm.OpenMusicFolderAsync(env.MusicFolder(1))
        await env.Vm.UploadAsync()
        // The offline handler fails the first upload request.
        Assert.True(env.Vm.HasError)
        Assert.Contains("Press Upload to resume", env.Vm.ErrorText)
        Assert.False(env.Vm.IsBusy)
        Assert.False(env.Vm.IsUploading)
        Assert.False(env.Vm.CanCancel)
        Assert.Equal("", env.Vm.BusyTitle)
        Assert.True(env.Vm.CanUpload)
    }

    @Fact
    async func Startup_Path_Is_Opened_After_Initialization() {
        using let env = TestEnv()
        env.Vm.StartupPath = env.MusicFolder(2)
        await env.Vm.InitializeAsync()
        Assert.True(env.Vm.HasProject)
        Assert.Equal(2, env.Vm.Tracks.Count)
    }

    @Fact
    async func Every_Change_Notification_Carries_A_Property_Name() {
        using let env = TestEnv()
        await env.Store.SaveAsync(env.SignedInTokens())
        await env.Vm.InitializeAsync()
        await env.Vm.OpenMusicFolderAsync(env.MusicFolder(2))
        env.Vm.SetTrackIncluded(env.Vm.Tracks[0], false)
        env.Vm.CardTitle = "Bedtime"
        env.Vm.ToggleSettings()
        env.Vm.ShowPreviewState("Uploading", true, 0.5, "Uploading 1 of 2", "", "")
        Assert.NotEmpty(env.ChangedNames)
        Assert.DoesNotContain(nil, env.ChangedNames)
        for name in []string{"IsSignedIn", "HasProject", "Tracks", "CardTitle", "IsSettingsOpen", "IsBusy", "Progress", "CanUpload"} {
            if name != "Tracks" {
                Assert.Contains(name, env.ChangedNames)
            }
        }
    }

    @Fact
    async func Track_Rows_Report_Their_Own_Property_Names() {
        using let env = TestEnv()
        await env.Vm.InitializeAsync()
        await env.Vm.OpenMusicFolderAsync(env.MusicFolder(1))
        let row = env.Vm.Tracks[0]
        let names = List[string?]()
        row.PropertyChanged += (s object?, e System.ComponentModel.PropertyChangedEventArgs) -> names.Add(e.PropertyName)
        row.Title = "Renamed"
        row.IsIncluded = false
        row.Number = 7
        Assert.Equal(3, names.Count)
        Assert.Equal("Title", names[0])
        Assert.Equal("IsIncluded", names[1])
        Assert.Equal("Number", names[2])
        row.Title = "   "
        row.Commit()
        Assert.Equal(row.Track.OriginalTitle, row.Track.Title)
    }

    @Fact
    func Preview_State_Drives_The_Busy_Flags() {
        using let env = TestEnv()
        env.Vm.ShowPreviewState("Uploading", true, 0.4, "Uploading 2 of 5", "", "")
        Assert.True(env.Vm.IsBusy)
        Assert.True(env.Vm.IsUploading)
        Assert.False(env.Vm.CanOpenBook)
        env.Vm.ShowPreviewState("", false, 1.0, "Done.", "", "https://my.yotoplay.com/card/abc/edit")
        Assert.False(env.Vm.IsBusy)
        Assert.True(env.Vm.HasResult)
        env.Vm.OpenCard()
        Assert.Equal([]string{"https://my.yotoplay.com/card/abc/edit"}, env.OpenedUrls.ToArray())
    }

    @Fact
    func Ui_Progress_Goes_Through_The_Poster() {
        let log = List[string]()
        let posted = List[Action]()
        let progress = UiProgress[int32]((a Action) -> posted.Add(a), (v int32) -> log.Add("v${v}"))
        let asInterface IProgress[int32] = progress
        asInterface.Report(3)
        Assert.Empty(log)
        Assert.Single(posted)
        posted[0]()
        Assert.Equal([]string{"v3"}, log.ToArray())
    }

    @Fact
    func Posts_Run_Inline_Without_A_Ui_Thread_Or_Poster() {
        // xUnit runs tests under its own SynchronizationContext; take it away to model a headless caller.
        let previous = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        using let env = TestEnv()
        SynchronizationContext.SetSynchronizationContext(previous)
        var ran = false
        env.Vm.PostToUi(() -> { ran = true })
        Assert.True(ran)
        var viaPoster = 0
        env.Vm.UiPost = (a Action) -> {
            viaPoster += 1
            a()
        }
        env.Vm.PostToUi(() -> { ran = true })
        Assert.Equal(1, viaPoster)
    }
}
