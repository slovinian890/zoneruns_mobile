import ActivityKit
import Foundation

/// What the card shows. The app and the widget are separate programs that hand
/// this over as JSON, and iOS matches them by this type's name. So the same file
/// is in modules/live-run-activity/ios and targets/live-run. Change both.
@available(iOS 16.2, *)
struct RunActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// The start, moved later by every pause, so the card can count by itself.
    var startedAt: Date
    var elapsedSeconds: Int
    /// "3.42"
    var distance: String
    /// "5:12"
    var pace: String
    var tiles: Int
    /// "1.3 km back to your start"
    var hint: String
    var isLoopClosed: Bool
    var isPaused: Bool
  }
}
