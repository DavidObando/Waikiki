package Waikiki.Presentation

import CommunityToolkit.Mvvm.ComponentModel
import System
import Waikiki.Core

/// One row in the track list: editable title and an include checkbox over a PlannedTrack.
class TrackItemViewModel : ObservableObject {
    init(number int32, track PlannedTrack, canReorder bool) {
        this.number = number
        Track = track
        CanReorder = canReorder
        title = track.Title
        isIncluded = track.IncludedByDefault()
        DurationText = if let d = track.Duration { Formatting.Duration(d) } else { "—" }
        SizeText = Formatting.Size(track.AudioBytes)
    }

    /// Music tracks can be moved up and down; audiobook chapters keep their order.
    prop CanReorder bool {
        get;
        init;
    }

    prop Track PlannedTrack {
        get;
        init;
    }

    /// Stable identity for list keys (the source's resumable-upload key).
    prop Key string -> Track.Key

    prop DurationText string {
        get;
        init;
    }

    prop SizeText string {
        get;
        init;
    }

    private var number int32
    prop Number int32 {
        get { return number }
        set { SetProperty(ref number, value, "Number") }
    }

    private var title string
    prop Title string {
        get { return title }
        set { SetProperty(ref title, value ?? "", "Title") }
    }

    private var isIncluded bool
    prop IsIncluded bool {
        get { return isIncluded }
        set { SetProperty(ref isIncluded, value, "IsIncluded") }
    }

    /// Copies the edited values back to the underlying track before a job runs.
    func Commit() {
        Track.Title = if string.IsNullOrWhiteSpace(Title) { Track.OriginalTitle } else { Title.Trim() }
        Track.IsIncluded = IsIncluded
    }
}
