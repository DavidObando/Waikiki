package Waikiki.App

import Goo
import Goo.Widgets
import System
import System.Collections.Generic
import Waikiki.Presentation

partial class Shell {

    // ---- REVIEW (a book or folder is open) --------------------------------------------------

    private func BroadcastTriad() Blob {
        let hasSrc = vm.HasProject
        let srcState = if hasSrc { PlateState.Nominal } else { PlateState.Standby }
        let chapState = if vm.HasProblems { PlateState.Alert } else if hasSrc { PlateState.Nominal } else { PlateState.Standby }
        let yotoState = if vm.HasError {
            PlateState.Alert
        } else if vm.IsUploading {
            PlateState.Busy
        } else if vm.HasResult {
            PlateState.Nominal
        } else if vm.IsSignedIn {
            PlateState.Info
        } else {
            PlateState.Standby
        }
        let yotoWord = if vm.IsUploading {
            "${int32(Math.Round(vm.Progress * 100.0))}% TX"
        } else if vm.HasResult {
            "Published"
        } else if vm.IsSignedIn {
            "Linked"
        } else {
            "Signed out"
        }
        return Ui.PipelineTriad(p, []TriadStage{
            TriadStage("01", "Source", if hasSrc { if vm.IsMusic { "Music" } else { "M4B" } } else { "Standby" }, srcState),
            TriadStage("02", if vm.IsMusic { "Tracks" } else { "Chapters" }, if vm.HasProblems { "Check" } else if hasSrc { vm.SelectedSummary } else { "Idle" }, chapState),
            TriadStage("03", "Yoto", yotoWord, yotoState),
        })
    }

    private func ReviewPage() Blob {
        return Column{
            Flex: 1.0,
            MinHeight: 0.0,
            Padding: Edges(14.0, 20.0),
            Gap: 12.0,
            SourceStrip(),
            BroadcastTriad(),
            Row{
                Flex: 1.0,
                MinHeight: 0.0,
                Gap: 16.0,
                // Fluid: 300 px at the default size, down to 220 px in a small window.
                Column{
                    Width: Length.Percent(30.0),
                    MinWidth: 220.0,
                    MaxWidth: 300.0,
                    FlexShrink: 0.0,
                    MinHeight: 0.0,
                    OverflowY: Overflow.Scroll,
                    CardPanel(),
                },
                Column{
                    Flex: 1.0,
                    MinWidth: 0.0,
                    MinHeight: 0.0,
                    TracksPanel(),
                },
            },
        }
    }

    /// What is open, and the two ways to open something else.
    private func SourceStrip() Blob {
        return Row{
            Gap: 10.0,
            AlignItems: AlignItems.Center,
            FlexShrink: 0.0,
            Ui.Plate(p, PlateState.Info, if vm.IsMusic { "Music" } else { "Audiobook" }),
            Column{
                Flex: 1.0,
                MinWidth: 0.0,
                Tooltip{
                    Text: vm.SourcePath,
                    Target: Container{MinWidth: 0.0, Ui.Mono(Ui.MiddleEllipsis(vm.SourcePath, 90), p.Muted, 12.5)},
                },
            },
            Ui.Btn(p, "Choose audiobook…", Ui.Async(() -> ChooseAudiobookAsync()), BtnKind.Ghost, !vm.CanOpenBook, Icons.Book),
            Ui.Btn(p, "Choose music folder…", Ui.Async(() -> ChooseMusicFolderAsync()), BtnKind.Ghost, !vm.CanOpenBook, Icons.Music),
        }
    }

    private func FieldLabel(text string) Blob -> Ui.Caps(text, p.Muted, 12.0)

    private func CardPanel() Blob {
        let flags = [vm.Tracks.Count]bool
        var includedCount = 0
        for i in 0 ... vm.Tracks.Count {
            let on = vm.Tracks[i].IsIncluded
            flags[i] = on
            if on {
                includedCount += 1
            }
        }
        let headroom = Math.Clamp(float64(includedCount) / 100.0, 0.0, 1.0)
        return Ui.Panel(p, "Card", "Cover", Column{
            Padding: 14.0,
            Gap: 11.0,
            CoverView(),
            Column{
                Gap: 5.0,
                FieldLabel("Card title"),
                TextField{
                    Value: vm.CardTitle,
                    AccessibilityName: "Card title",
                    Disabled: vm.IsBusy,
                    OnChange: (v string) -> { vm.CardTitle = v },
                },
            },
            Ui.Body(vm.BookSummary, p.Muted, 13.0),
            Column{
                Gap: 4.0,
                Row{
                    AlignItems: AlignItems.Center,
                    Ui.Caps("Allocation", p.Muted, 11.0),
                    Ui.Spacer(),
                    Ui.Mono("${includedCount} / 100 max", if includedCount > 100 { p.AlertText } else { p.Muted }, 11.0),
                },
                Ui.ChapterAllocationBar(p, flags, 20.0),
                Row(){Ui.LevelBar(p, headroom, 16, 6.0, if includedCount > 100 { p.AlertText } else { p.Accent })},
            },
            Row(){
                Ui.Btn(p, "Choose cover…", Ui.Async(() -> ChooseCoverAsync()), BtnKind.Secondary, !vm.CanOpenBook, Icons.Picture),
            },
        }, nil, false, nil, "01", "表紙", true)
    }

    private func CoverView() Blob {
        if let image = cover {
            return Container{
                Width: Length.Percent(100.0),
                AspectRatio: 1.0,
                FlexShrink: 0.0,
                BorderWidth: 1.0,
                BorderColor: p.Line,
                Padding: 4.0,
                Image{Source: image, Width: Length.Percent(100.0), Height: Length.Percent(100.0), Fit: ContentFit.Cover, AccessibilityName: "Cover"},
            }
        }
        let title = if coverUnreadable { "Preview unavailable" } else { "No cover" }
        let note = if coverUnreadable {
            "This picture can't be shown here, but it will still be used for the card."
        } else {
            "Yoto shows its default picture. Choose one, or drop an image here."
        }
        return Column{
            Width: Length.Percent(100.0),
            AspectRatio: 1.0,
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            Gap: 10.0,
            Padding: 20.0,
            BackgroundColor: p.Surface2,
            BorderWidth: 1.0,
            BorderColor: p.Line,
            AccessibilityName: title,
            Ui.Icon(Icons.Picture, 40.0, p.Muted),
            Ui.Caps(title, p.Ink, 14.0, 600.0),
            Text{Content: note, FontSize: 12.5, LineHeight: 1.4, Color: p.Muted, TextAlign: TextAlign.Center},
        }
    }

    private func TracksPanel() Blob {
        let body = Column{
            Flex: 1.0,
            MinHeight: 0.0,
        }
        if vm.HasProblems {
            body.Add(Column{
                FlexShrink: 0.0,
                BackgroundColor: p.Surface2,
                BorderWidth: Edges{Bottom: 1.0},
                BorderColor: Edges[Color]{Bottom: p.Line},
                Accessibility: Accessibility{Role: AccessibilityRole.Alert, Name: "Can't upload yet: " + vm.ProblemsText},
                Ui.Hazard(p, 6.0),
                Row{
                    Padding: Edges(8.0, 12.0),
                    Gap: 12.0,
                    AlignItems: AlignItems.Center,
                    Ui.EmergencyHex(p, false, 24.0),
                    Ui.Plate(p, PlateState.Alert, "Can't upload"),
                    Column{Flex: 1.0, MinWidth: 0.0, Ui.Body(vm.ProblemsText, p.Ink, 13.5)},
                },
            })
        }
        body.Add(TrackHeader())
        let list = Column{Padding: Edges{Bottom: 8.0}}
        var index = 0
        let count = vm.Tracks.Count
        for t in vm.Tracks {
            list.Add(TrackRow(t, index, count))
            index += 1
        }
        body.Add(Column{Flex: 1.0, MinHeight: 0.0, OverflowY: Overflow.Scroll, list})
        return Ui.Panel(p, "Tracks", if vm.IsMusic { "Songs" } else { "Chapters" }, body, Ui.Mono(vm.SelectedSummary, p.Muted, 12.0), true, nil, "02", "構成")
    }

    private func TrackHeader() Blob {
        let row = Row{
            Height: 30.0,
            FlexShrink: 0.0,
            Padding: Edges(0.0, 12.0),
            Gap: 10.0,
            AlignItems: AlignItems.Center,
            BorderWidth: Edges{Bottom: 1.0},
            BorderColor: Edges[Color]{Bottom: p.Line},
            Container{Width: 20.0, Ui.Caps("On", p.Muted, 12.0)},
            Container{Width: 28.0, Ui.Caps("#", p.Muted, 12.0)},
            Container{Flex: 1.0, MinWidth: 0.0, Ui.Caps("Title", p.Muted, 12.0)},
            Container{Width: 64.0, AlignItems: AlignItems.End, Ui.Caps("Length", p.Muted, 12.0)},
            Container{Width: 72.0, AlignItems: AlignItems.End, Ui.Caps("Size", p.Muted, 12.0)},
        }
        if vm.IsMusic {
            row.Add(Container{Width: 62.0, Ui.Caps("Order", p.Muted, 12.0)})
        }
        return row
    }

    /// One track: include checkbox, number, editable title, length, size and (music) move buttons.
    private func TrackRow(t TrackItemViewModel, index int32, count int32) Blob {
        let included = t.IsIncluded
        let row = Row{
            Key: "track-" + t.Key,
            Height: 44.0,
            FlexShrink: 0.0,
            Padding: Edges(0.0, 12.0),
            Gap: 10.0,
            AlignItems: AlignItems.Center,
            BackgroundColor: if index % 2 == 1 { p.RowAlt } else { Color.Transparent },
            Container{
                Width: 20.0,
                Checkbox{
                    Value: included,
                    AccessibilityName: "Include “${t.Title}”",
                    Disabled: vm.IsBusy,
                    OnChange: (v bool) -> vm.SetTrackIncluded(t, v),
                },
            },
            Text{Content: "${t.Number}", FontFamily: Fonts.Mono, FontSize: 13.0, Color: p.Muted, Width: 28.0, FlexShrink: 0.0, TextWrap: TextWrap.NoWrap},
            Container{
                Flex: 1.0,
                MinWidth: 0.0,
                TextField{
                    Handle: if index == focusTrack { focusHandle } else { nil },
                    Value: t.Title,
                    AccessibilityName: "Title of track ${t.Number}",
                    Disabled: vm.IsBusy,
                    OnChange: (v string) -> { t.Title = v },
                    // Calm list: a hairline frame that strengthens on hover and turns accent on focus.
                    Style: Style{
                        BorderColor: p.Line,
                        BackgroundColor: Color.Transparent,
                        HoverStyle: Style{BorderColor: p.LineStrong},
                        FocusStyle: Style{BorderColor: p.Accent},
                    },
                },
            },
            Text{Content: t.DurationText, FontFamily: Fonts.Mono, FontSize: 13.0, Color: if included { p.Ink } else { p.Muted }, Width: 64.0, FlexShrink: 0.0, TextAlign: TextAlign.End, TextWrap: TextWrap.NoWrap},
            Text{Content: t.SizeText, FontFamily: Fonts.Mono, FontSize: 13.0, Color: p.Muted, Width: 72.0, FlexShrink: 0.0, TextAlign: TextAlign.End, TextWrap: TextWrap.NoWrap},
        }
        if t.CanReorder {
            row.Add(Row{
                Width: 62.0,
                FlexShrink: 0.0,
                Gap: 2.0,
                IconButton(Icons.ChevronUp, "Move “${t.Title}” up", index == 0 || vm.IsBusy, () -> vm.MoveTrack(t, -1)),
                IconButton(Icons.ChevronDown, "Move “${t.Title}” down", index == count - 1 || vm.IsBusy, () -> vm.MoveTrack(t, 1)),
            })
        }
        return row
    }

    private func IconButton(icon VectorPath, label string, disabled bool, onClick Callback) Blob {
        return Button{
            OnClick: onClick,
            Disabled: disabled,
            Width: 30.0,
            Height: 30.0,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            BorderWidth: if p.HighContrast { 2.0 } else { 1.0 },
            BorderColor: if disabled { p.Line } else { p.LineStrong },
            HoverStyle: Style{BackgroundColor: p.Hover},
            FocusStyle: Style{OutlineWidth: 2.0, OutlineOffset: 2.0, OutlineColor: p.Accent},
            Cursor: if disabled { Cursor.Default } else { Cursor.Pointer },
            AccessibilityName: label,
            Ui.Icon(icon, 16.0, if disabled { p.Disabled } else { p.Ink }),
        }
    }

    // ---- SETTINGS ----------------------------------------------------------------------------

    private func PrefWord(value bool?) string -> if value == nil { "Unknown" } else if value == true { "On" } else { "Off" }

    private func SettingsPage() Blob {
        let prefs = window?.Preferences
        let themeId = if followSystem { "system" } else { ThemeName(choice) }

        let registration = Ui.Panel(p, "Yoto", "App registration", Column{
            Padding: 16.0,
            Gap: 12.0,
            Ui.Body("Using ${vm.ClientSourceText}.", p.Ink, 14.0),
            Column{
                Gap: 6.0,
                FieldLabel("Custom client ID"),
                TextField{
                    Value: vm.ClientId,
                    Placeholder: "Custom client ID (leave empty to use the built-in one)",
                    AccessibilityName: "Custom client ID",
                    Disabled: vm.IsBusy,
                    OnChange: (v string) -> { vm.ClientId = v },
                    OnSubmit: Callback[string]((v string) -> vm.SaveClientIdAsync()),
                },
            },
            Row{
                Gap: 8.0,
                FlexWrap: FlexWrap.Wrap,
                Ui.Btn(p, "Save", Ui.Async(() -> vm.SaveClientIdAsync()), BtnKind.Primary, vm.IsBusy),
                Ui.Btn(p, "Use built-in default", Ui.Async(() -> vm.UseDefaultClientIdAsync()), BtnKind.Secondary, vm.IsBusy),
            },
            Ui.Body("Only needed if you build Waikiki yourself or Yoto stops accepting the built-in one. Register an app at dashboard.yoto.dev, add http://127.0.0.1:8787/callback as its redirect URI, and enable the content and icon scopes. Changing the client ID signs you out.", p.Muted, 13.0),
        })

        let storage = Column{
            Padding: 16.0,
            Gap: 12.0,
            Ui.Readout(p, "Where your Yoto login is kept", vm.StoreDescription, false),
        }
        if vm.StoreIsPlainFile {
            storage.Add(Row{
                Gap: 10.0,
                AlignItems: AlignItems.Start,
                Ui.Plate(p, PlateState.Caution, "Caution"),
                Column{Flex: 1.0, MinWidth: 0.0, Ui.Body("No operating-system secret store was found, so the login is kept in a file only you can read, without encryption.", p.Ink, 13.5)},
            })
        }
        storage.Add(Column{Gap: 4.0, Ui.Caps("Data folder", p.Muted, 12.0), Ui.Mono(Ui.MiddleEllipsis(vm.DataDirectory, 64), p.Ink, 12.5)})
        let login = Ui.Panel(p, "Login", "Storage", storage)

        let appearance = Ui.Panel(p, "Appearance", "Themes", Column{
            Padding: 16.0,
            Gap: 14.0,
            Ui.ThemeSwatches(p, ThemeName(choice), (id string) -> {
                SetTheme(Palettes.ParseTheme(id) ?? ThemeChoice.Deck, false)
            }),
            RadioGroup{
                Items: []RadioOption{
                    RadioOption("system", "Follow the system", "Switches between Deck and Daylight with your computer's appearance."),
                    RadioOption("deck", "Deck — NERV Amber", "Near-black ground with phosphor amber accent."),
                    RadioOption("unit01", "Unit-01 — Violet & Mint", "Obsidian-violet ground with electric violet and acid-mint telemetry."),
                    RadioOption("unit02", "Unit-02 — Vermilion & Gold", "Warm obsidian ground with vermilion accent and amber readouts."),
                    RadioOption("mono", "Mono — Zero-Hue Tactical", "High-contrast monochrome console; state conveyed by shape and text."),
                    RadioOption("daylight", "Daylight — Warm Paper", "Light ground for bright rooms."),
                },
                SelectedId: themeId,
                OnSelect: (id string) -> {
                    if id == "system" {
                        SetTheme(choice, true)
                    } else {
                        SetTheme(Palettes.ParseTheme(id) ?? ThemeChoice.Deck, false)
                    }
                },
            },
            Ui.Divider(p),
            Checkbox{
                Value: vm.BilingualTagsPreference,
                Label: "Bilingual telemetry micro-tags",
                Description: "Show subtle Japanese control-room sub-tags on panel headers and readouts.",
                OnChange: (v bool) -> {
                    vm.BilingualTagsPreference = v
                    Ui.BilingualTags = v
                    Rebuild()
                },
            },
            Ui.Divider(p),
            Row{
                Gap: 16.0,
                Column{Flex: 1.0, MinWidth: 0.0, Ui.Readout(p, "Reduced motion (OS)", PrefWord(prefs?.ReducedMotion))},
                Column{Flex: 1.0, MinWidth: 0.0, Ui.Readout(p, "Increased contrast (OS)", PrefWord(prefs?.HighContrast))},
            },
            Ui.Body("Both follow your computer's accessibility settings. Increased contrast switches to pure black and white with heavier borders.", p.Muted, 13.0),
        }, nil, false, nil, "03", "外観")

        return Column{
            Flex: 1.0,
            MinHeight: 0.0,
            Padding: 20.0,
            Gap: 14.0,
            OverflowY: Overflow.Scroll,
            Row{
                AlignItems: AlignItems.Center,
                FlexShrink: 0.0,
                Ui.Display("Settings", p.Ink, 26.0),
                Ui.Spacer(),
                Ui.Btn(p, "Done", () -> { vm.IsSettingsOpen = false }, BtnKind.Secondary, false, Icons.Close),
            },
            Row{
                Gap: 16.0,
                AlignItems: AlignItems.Start,
                FlexShrink: 0.0,
                Column{Flex: 1.0, MinWidth: 0.0, Gap: 16.0, registration, login},
                Column{Flex: 1.0, MinWidth: 0.0, Gap: 16.0, appearance},
            },
        }
    }
}
