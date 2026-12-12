package Waikiki.Presentation.Tests

import System
import System.Collections.Generic
import System.ComponentModel
import System.IO
import System.Net.Http
import System.Threading
import System.Threading.Tasks
import Waikiki.Core.Storage
import Waikiki.Presentation
import Waikiki.TestSupport
import Waikiki.Yoto

/// Fails every request, so nothing ever reaches Yoto.
class OfflineHandler : HttpMessageHandler {
    var Requests int32 = 0

    protected override func SendAsync(request HttpRequestMessage, ct CancellationToken) Task[HttpResponseMessage] {
        Requests += 1
        return Task.FromException[HttpResponseMessage](HttpRequestException("offline (test)"))
    }
}

/// A view model over a temporary data folder, an in-memory token store, an offline HTTP client
/// and a recording browser launcher. Dispose deletes the folder.
class TestEnv : IDisposable {
    let Dir string
    let Store MemoryTokenStore = MemoryTokenStore()
    let Handler OfflineHandler = OfflineHandler()
    let OpenedUrls List[string] = List[string]()
    let ChangedNames List[string?] = List[string?]()
    let Env Dictionary[string, string] = Dictionary[string, string]()
    let Vm MainViewModel

    init() {
        Dir = Path.Combine(Path.GetTempPath(), "waikiki-vm-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(Dir)
        let options = MainViewModelOptions()
        options.DataDirectory = Dir
        let store = Store
        options.TokenStoreFactory = (d string) -> Task.FromResult(TokenStoreChoice(store, "test store", true))
        options.Http = HttpClient(Handler)
        let urls = OpenedUrls
        options.OpenUrl = (url string) -> urls.Add(url)
        let env = Env
        options.GetEnvironment = (name string) -> {
            if env.TryGetValue(name, out let v) {
                return v
            }
            return nil
        }
        Vm = MainViewModel(options)
        let names = ChangedNames
        Vm.PropertyChanged += (s object?, e PropertyChangedEventArgs) -> names.Add(e.PropertyName)
    }

    func SignedInTokens() TokenSet -> TokenSet("access", "refresh", DateTimeOffset.UtcNow.AddHours(1.0))

    /// A folder of `count` short untagged MP3 files named 1.mp3, 2.mp3, ...
    func MusicFolder(count int32) string {
        let folder = Path.Combine(Dir, "music")
        Directory.CreateDirectory(folder)
        for i in 1 ... count + 1 {
            File.WriteAllBytes(Path.Combine(folder, "${i}.mp3"), Mp3Fixture.Frames(40))
        }
        return folder
    }

    func Dispose() {
        if Directory.Exists(Dir) {
            Directory.Delete(Dir, true)
        }
    }
}
