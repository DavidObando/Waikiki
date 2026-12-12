package Waikiki.App

import Goo

/// Square 24×24 vector glyphs (no icon font needed). Status and chrome glyphs come from Maui's set.
class Icons {
    shared {
        // Content
        let Book VectorPath = VectorPath.Parse("M2 4h7a3 3 0 0 1 3 2 3 3 0 0 1 3-2h7v15h-7a2 2 0 0 0-2 2h-2a2 2 0 0 0-2-2H2zM4 6v11h5c.7 0 1.4.2 2 .5V7a1 1 0 0 0-1-1zm16 0h-6a1 1 0 0 0-1 1v10.5c.6-.3 1.3-.5 2-.5h5z", 24.0, 24.0)
        let Music VectorPath = VectorPath.Parse("M9 3h12v13.5a3.5 3.5 0 1 1-2-3.16V8h-8v10.5a3.5 3.5 0 1 1-2-3.16z", 24.0, 24.0)
        let Picture VectorPath = VectorPath.Parse("M3 4h18v16H3zM5 6v10.6l4.5-4.6 3 3 3.5-4 3 3.4V6zM8.5 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z", 24.0, 24.0)
        let Folder VectorPath = VectorPath.Parse("M2 5h8l2 2h10v13H2zM4 9v9h16V9z", 24.0, 24.0)
        let Drop VectorPath = VectorPath.Parse("M11 3h2v9.2l2.6-2.6L17 11l-5 5-5-5 1.4-1.4 2.6 2.6zM3 15h2v4h14v-4h2v6H3z", 24.0, 24.0)

        // Account and chrome
        let User VectorPath = VectorPath.Parse("M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 20c0-3.3 3.6-6 8-6s8 2.7 8 6v1H4z", 24.0, 24.0)
        let SignOut VectorPath = VectorPath.Parse("M10 3h10v18H10v-2h8V5h-8zM8.6 7.6L10 9l-2 2h8v2H8l2 2-1.4 1.4L4.2 12z", 24.0, 24.0)
        let Settings VectorPath = VectorPath.Parse("M3 5h9v2H3zM16 5h5v2h-5zM12 3h4v6h-4zM3 11h3v2H3zM10 11h11v2H10zM6 9h4v6H6zM3 17h11v2H3zM18 17h3v2h-3zM14 15h4v6h-4z", 24.0, 24.0)
        let External VectorPath = VectorPath.Parse("M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14zM5 5h6v2H7v10h10v-4h2v6H5z", 24.0, 24.0)
        let Upload VectorPath = VectorPath.Parse("M11 21h2V10.8l3.6 3.6L18 13l-6-6-6 6 1.4 1.4 3.6-3.6zM4 3h16v2H4z", 24.0, 24.0)
        let Close VectorPath = VectorPath.Parse("M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z", 24.0, 24.0)
        let ChevronUp VectorPath = VectorPath.Parse("M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z", 24.0, 24.0)
        let ChevronDown VectorPath = VectorPath.Parse("M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z", 24.0, 24.0)

        // Status (always shown with a word)
        let CheckCircle VectorPath = VectorPath.Parse("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8z", 24.0, 24.0)
        let Warning VectorPath = VectorPath.Parse("M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z", 24.0, 24.0)
        let Error VectorPath = VectorPath.Parse("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-2h2zm0-4h-2V7h2z", 24.0, 24.0)
        let Info VectorPath = VectorPath.Parse("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2zm0-8h-2V7h2z", 24.0, 24.0)
        let Standby VectorPath = VectorPath.Parse("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM7 11h10v2H7z", 24.0, 24.0)
        let Busy VectorPath = VectorPath.Parse("M12 2a10 10 0 1 0 10 10h-2.5A7.5 7.5 0 1 1 12 4.5zM12 7a5 5 0 1 0 5 5h-2.5A2.5 2.5 0 1 1 12 9.5z", 24.0, 24.0)
    }
}
