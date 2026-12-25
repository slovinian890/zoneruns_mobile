import ActivityKit
import ExpoModulesCore

struct RunCardState: Record {
  @Field var startedAtMs: Double = 0
  @Field var elapsedSeconds: Int = 0
  @Field var distance: String = "0.00"
  @Field var pace: String = "0:00"
  @Field var tiles: Int = 0
  @Field var hint: String = ""
  @Field var isLoopClosed: Bool = false
  @Field var isPaused: Bool = false
}

/// Shows, changes and removes the Live Activity of a run. On iPhones before
/// iOS 16.2, or with Live Activities switched off, every call does nothing.
public class LiveRunActivityModule: Module {
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("LiveRunActivity")

    Events("onPause", "onResume")

    OnCreate {
      // Posted by the card's button, see targets/live-run/_shared/RunIntents.swift.
      self.forward("zoneruns.run.pause", to: "onPause")
      self.forward("zoneruns.run.resume", to: "onResume")
      // A card left over from a run that ended because the app was closed.
      if #available(iOS 16.2, *) {
        Task { await RunCard.end() }
      }
    }

    OnDestroy {
      self.observers.forEach { NotificationCenter.default.removeObserver($0) }
      self.observers = []
    }

    AsyncFunction("start") { (state: RunCardState) -> Void in
      if #available(iOS 16.2, *) {
        try RunCard.start(state)
      }
    }

    AsyncFunction("update") { (state: RunCardState) async -> Void in
      if #available(iOS 16.2, *) {
        await RunCard.update(state)
      }
    }

    AsyncFunction("end") { () async -> Void in
      if #available(iOS 16.2, *) {
        await RunCard.end()
      }
    }
  }

  private func forward(_ notification: String, to event: String) {
    let observer = NotificationCenter.default.addObserver(
      forName: Notification.Name(notification),
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.sendEvent(event)
    }
    observers.append(observer)
  }
}

@available(iOS 16.2, *)
private enum RunCard {
  /// The app sends something at least every 30 seconds. After this long without
  /// news it isn't recording anymore, and the card says so.
  static let staleAfter: TimeInterval = 180

  static func start(_ state: RunCardState) throws {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    _ = try Activity<RunActivityAttributes>.request(
      attributes: RunActivityAttributes(),
      content: content(of: state),
      pushType: nil
    )
  }

  static func update(_ state: RunCardState) async {
    let latest = content(of: state)
    for card in Activity<RunActivityAttributes>.activities {
      await card.update(latest)
    }
  }

  static func end() async {
    for card in Activity<RunActivityAttributes>.activities {
      await card.end(nil, dismissalPolicy: .immediate)
    }
  }

  private static func content(of state: RunCardState) -> ActivityContent<RunActivityAttributes.ContentState> {
    ActivityContent(
      state: RunActivityAttributes.ContentState(
        startedAt: Date(timeIntervalSince1970: state.startedAtMs / 1000),
        elapsedSeconds: state.elapsedSeconds,
        distance: state.distance,
        pace: state.pace,
        tiles: state.tiles,
        hint: state.hint,
        isLoopClosed: state.isLoopClosed,
        isPaused: state.isPaused
      ),
      // A paused run may rest for as long as it likes.
      staleDate: state.isPaused ? nil : Date().addingTimeInterval(staleAfter)
    )
  }
}
