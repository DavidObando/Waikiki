package Waikiki.Core

import System
import System.IO
import System.Text.Json.Nodes
import System.Threading
import System.Threading.Tasks
import Waikiki.Yoto

/// User settings. The Yoto client ID is entered here (and never committed to the repo).
class AppSettings {
    var ClientId string? = nil
    var LastFolder string? = nil

    /// Window theme: "system" (follow the OS, the default), "deck", "daylight", "unit01", "unit02", or "mono".
    var Theme string = "system"

    /// Show subtle Japanese telemetry micro-tags in chrome headers.
    var BilingualTags bool = true

    /// Optional accent colour override as "#RRGGBB"; nil keeps the theme's own accent.
    var Accent string? = nil

    func ToJson() string {
        let o = JsonObject()
        o["clientId"] = ClientId
        o["lastFolder"] = LastFolder
        o["theme"] = Theme
        o["bilingualTags"] = BilingualTags
        o["accent"] = Accent
        return o.ToJsonString()
    }

    shared {
        func FromJson(json string) AppSettings {
            let s = AppSettings()
            if let node = JsonNode.Parse(json) {
                s.ClientId = node["clientId"]?.ToString()
                s.LastFolder = node["lastFolder"]?.ToString()
                s.Theme = NormalizeTheme(node["theme"]?.ToString())
                if let bt = node["bilingualTags"]?.ToString() {
                    if bool.TryParse(bt, out let parsed) {
                        s.BilingualTags = parsed
                    }
                }
                s.Accent = node["accent"]?.ToString()
            }
            return s
        }

        /// Unknown or missing values mean "follow the system".
        func NormalizeTheme(value string?) string {
            return switch value {
                case "deck", "daylight", "unit01", "unit02", "mono": value
                default: "system"
            }
        }
    }
}

class AppSettingsStore {
    shared {
        /// Serializes every load and save in the process. Settings are saved from several places (the
        /// theme switch saves in the background), and on Windows overlapping writes or replaces of the
        /// same file fail or expose a partial file.
        private let gate SemaphoreSlim = SemaphoreSlim(1, 1)
    }

    private let path string

    init(path string) {
        this.path = path
    }

    async func LoadAsync() AppSettings {
        await gate.WaitAsync()
        // try/finally without catch: not affected by the G# async finally bug (gsharp#6476).
        try {
            return await LoadCoreAsync()
        } finally {
            gate.Release()
        }
    }

    async func SaveAsync(settings AppSettings) {
        await gate.WaitAsync()
        try {
            // Serialize inside the gate, so the last writer always writes the latest values.
            let json = settings.ToJson()
            let dir = Path.GetDirectoryName(path)
            if !string.IsNullOrEmpty(dir) {
                Directory.CreateDirectory(dir)
            }
            // A unique temporary name: two processes (or a crashed earlier write) never share one.
            let temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp"
            await File.WriteAllTextAsync(temp, json)
            File.Move(temp, path, true)
        } finally {
            gate.Release()
        }
    }

    private async func LoadCoreAsync() Task[AppSettings] {
        if !File.Exists(path) {
            return AppSettings()
        }
        var loaded AppSettings? = nil
        try {
            loaded = AppSettings.FromJson(await File.ReadAllTextAsync(path))
        } catch (e Exception) {
            // A corrupt settings file should not prevent the app from starting.
            loaded = nil
        }
        return loaded ?? AppSettings()
    }
}
