package Waikiki.Core.Tests

import System
import System.Collections.Generic
import System.IO
import System.Threading.Tasks
import Waikiki.Core
import Xunit

class SettingsTests {
    shared {
        private func TempDir() string -> Path.Combine(Path.GetTempPath(), "waikiki-settings-" + Guid.NewGuid().ToString("N"))

        private func Cleanup(dir string) {
            if Directory.Exists(dir) {
                Directory.Delete(dir, true)
            }
        }
    }

    @Fact
    func Theme_Defaults_To_System_And_Unknown_Values_Fall_Back() {
        Assert.Equal("system", AppSettings().Theme)
        Assert.True(AppSettings().BilingualTags)
        Assert.Equal("system", AppSettings.FromJson("{}").Theme)
        Assert.Equal("system", AppSettings.FromJson("{\"theme\":\"neon\"}").Theme)
        Assert.Equal("deck", AppSettings.FromJson("{\"theme\":\"deck\"}").Theme)
        Assert.Equal("daylight", AppSettings.FromJson("{\"theme\":\"daylight\"}").Theme)
        Assert.Equal("unit01", AppSettings.FromJson("{\"theme\":\"unit01\"}").Theme)
        Assert.Equal("unit02", AppSettings.FromJson("{\"theme\":\"unit02\"}").Theme)
        Assert.Equal("mono", AppSettings.FromJson("{\"theme\":\"mono\"}").Theme)
    }

    @Fact
    async func Theme_And_Accent_Round_Trip() {
        let dir = TempDir()
        try {
            let store = AppSettingsStore(Path.Combine(dir, "settings.json"))
            let s = AppSettings()
            s.Theme = "unit01"
            s.BilingualTags = false
            s.Accent = "#3366FF"
            s.ClientId = "abc"
            await store.SaveAsync(s)
            let back = await store.LoadAsync()
            Assert.Equal("unit01", back.Theme)
            Assert.False(back.BilingualTags)
            Assert.Equal("#3366FF", back.Accent)
            Assert.Equal("abc", back.ClientId)
        } finally {
            Cleanup(dir)
        }
    }

    @Fact
    async func Concurrent_Saves_Leave_One_Valid_File_And_No_Temp_Files() {
        let dir = TempDir()
        try {
            let store = AppSettingsStore(Path.Combine(dir, "settings.json"))
            let tasks = List[Task]()
            for i in 0 ... 40 {
                let s = AppSettings()
                s.LastFolder = "folder-${i}"
                s.Theme = if i % 2 == 0 { "deck" } else { "daylight" }
                tasks.Add(Task.Run(() -> store.SaveAsync(s)))
            }
            await Task.WhenAll(tasks)
            let back = await store.LoadAsync()
            Assert.StartsWith("folder-", back.LastFolder!!)
            Assert.Equal(1, Directory.GetFiles(dir).Length)
        } finally {
            Cleanup(dir)
        }
    }
}
