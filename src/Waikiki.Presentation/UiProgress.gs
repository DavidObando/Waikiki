package Waikiki.Presentation

import System

/// IProgress that hands each report to a poster (the UI thread) instead of capturing a
/// SynchronizationContext. Goo installs its context only for the duration of callbacks, so a
/// System.Progress created elsewhere would raise its reports on worker threads.
class UiProgress[T] : IProgress[T] {
    private let post Action[Action]
    private let handler Action[T]

    init(post Action[Action], handler Action[T]) {
        this.post = post
        this.handler = handler
    }

    func Report(value T) {
        post(() -> handler(value))
    }
}
