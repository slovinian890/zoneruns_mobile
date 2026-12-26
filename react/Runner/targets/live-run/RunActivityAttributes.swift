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
    /// How far back to the start: 0 to 16 small hexagons.
    var progress: Int
    var isLoopClosed: Bool
    var isPaused: Bool
    var isOffline: Bool
    /// Paused by the runner, who may now end the run.
    var canEnd: Bool
    /// The runner's tiles, "#4FC3F7". More than one for a skin.
    var colors: [String]
    /// The look with the map, which comes with Premium.
    var isMap: Bool
    /// File name of the map in `RunCardPictures`. Empty until there is one.
    var picture: String
    /// "Run saved". Empty while the run goes on.
    var title: String
    /// "Switch on Competitive to take tiles". Empty when there's nothing left to do.
    var action: String
  }
}

/// The app draws the map and the widget shows it. Each can only see its own files
/// and those in this shared folder. The name is in app.json too.
enum RunCardPictures {
  static var folder: URL? {
    FileManager.default
      .containerURL(forSecurityApplicationGroupIdentifier: "group.com.filip90.runner")?
      .appendingPathComponent("run-card", isDirectory: true)
  }
}
