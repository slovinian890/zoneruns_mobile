import AppIntents
import Foundation

/// The buttons on the card. This file is in the app and in the widget: the widget
/// draws the buttons, but iOS runs `perform` inside the app, where
/// LiveRunActivityModule listens for the notification. Public, because iOS may
/// otherwise not find them in release builds.
@available(iOS 17.0, *)
public struct PauseRunIntent: LiveActivityIntent {
  public static var title: LocalizedStringResource = "Pause run"
  public static var isDiscoverable: Bool = false

  public init() {}

  public func perform() async throws -> some IntentResult {
    NotificationCenter.default.post(name: Notification.Name("zoneruns.run.pause"), object: nil)
    return .result()
  }
}

@available(iOS 17.0, *)
public struct ResumeRunIntent: LiveActivityIntent {
  public static var title: LocalizedStringResource = "Resume run"
  public static var isDiscoverable: Bool = false

  public init() {}

  public func perform() async throws -> some IntentResult {
    NotificationCenter.default.post(name: Notification.Name("zoneruns.run.resume"), object: nil)
    return .result()
  }
}

/// Only on the card of a paused run, so one tap in a pocket can't end it.
@available(iOS 17.0, *)
public struct EndRunIntent: LiveActivityIntent {
  public static var title: LocalizedStringResource = "End run"
  public static var isDiscoverable: Bool = false

  public init() {}

  public func perform() async throws -> some IntentResult {
    NotificationCenter.default.post(name: Notification.Name("zoneruns.run.stop"), object: nil)
    return .result()
  }
}
