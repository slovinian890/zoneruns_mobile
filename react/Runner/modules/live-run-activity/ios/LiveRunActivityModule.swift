import ActivityKit
import ExpoModulesCore
import UIKit

struct RunCardState: Record {
  @Field var startedAtMs: Double = 0
  @Field var elapsedSeconds: Int = 0
  @Field var distance: String = "0.00"
  @Field var pace: String = "0:00"
  @Field var tiles: Int = 0
  @Field var hint: String = ""
  @Field var progress: Int = 0
  @Field var isLoopClosed: Bool = false
  @Field var isPaused: Bool = false
  @Field var isOffline: Bool = false
  @Field var canEnd: Bool = false
  @Field var colors: [String] = []
  @Field var isMap: Bool = false
  @Field var picture: String = ""
  @Field var title: String = ""
  @Field var action: String = ""
}

struct CardMapShape: Record {
  @Field var color: String = "#FFFFFF"
  @Field var opacity: Double = 1
  /// 0 fills the shape.
  @Field var lineWidth: Double = 0
  /// Each line is x, y, x, y, …
  @Field var lines: [[Double]] = []
}

struct CardMapDrawing: Record {
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var ground: String = "#000000"
  @Field var shapes: [CardMapShape] = []
}

/// Shows, changes and removes the Live Activity of a run. On iPhones before
/// iOS 16.2, or with Live Activities switched off, every call does nothing.
public class LiveRunActivityModule: Module {
  private var observers: [NSObjectProtocol] = []
  /// Only used on the main thread.
  private var savingTask: UIBackgroundTaskIdentifier = .invalid

  public func definition() -> ModuleDefinition {
    Name("LiveRunActivity")

    Events("onPause", "onResume", "onStop")

    OnCreate {
      // Posted by the card's buttons, see targets/live-run/_shared/RunIntents.swift.
      self.forward("zoneruns.run.pause", to: "onPause")
      self.forward("zoneruns.run.resume", to: "onResume")
      self.forward("zoneruns.run.stop", to: "onStop")
      // A card left over from a run that ended because the app was closed.
      if #available(iOS 16.2, *) {
        Task { await RunCard.end() }
      }
    }

    OnDestroy {
      self.observers.forEach { NotificationCenter.default.removeObserver($0) }
      self.observers = []
    }

    AsyncFunction("start") { (state: RunCardState) async throws -> Void in
      if #available(iOS 16.2, *) {
        // The last run may still be on the lock screen.
        await RunCard.end()
        try RunCard.start(state)
      }
    }

    AsyncFunction("update") { (state: RunCardState) async -> Void in
      // GPS no longer keeps the app awake once a run is being saved.
      if !state.title.isEmpty { self.stayAwake() }
      if #available(iOS 16.2, *) {
        await RunCard.update(state)
      }
    }

    // The run is over. The card stays for so many minutes, or until `end` when that's 0.
    AsyncFunction("finish") { (state: RunCardState, minutes: Double) async -> Void in
      if #available(iOS 16.2, *) {
        await RunCard.finish(state, minutes: minutes)
      }
      self.allowSleep()
    }

    AsyncFunction("end") { () async -> Void in
      if #available(iOS 16.2, *) {
        await RunCard.end()
      }
      self.allowSleep()
    }

    // Answers with the picture's name, or nil when the app and the card share no folder.
    AsyncFunction("saveMap") { (map: CardMapDrawing) throws -> String? in
      try CardMapPainter.save(map)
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

  /// iOS gives about 30 seconds, enough to send the run to the server.
  private func stayAwake() {
    DispatchQueue.main.async {
      guard self.savingTask == .invalid else { return }
      self.savingTask = UIApplication.shared.beginBackgroundTask(withName: "Save run") { [weak self] in
        self?.allowSleep()
      }
    }
  }

  private func allowSleep() {
    DispatchQueue.main.async {
      guard self.savingTask != .invalid else { return }
      UIApplication.shared.endBackgroundTask(self.savingTask)
      self.savingTask = .invalid
    }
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

  static func finish(_ state: RunCardState, minutes: Double) async {
    let last = content(of: state, canGoStale: false)
    for card in Activity<RunActivityAttributes>.activities {
      if minutes > 0 {
        await card.end(last, dismissalPolicy: .after(Date().addingTimeInterval(minutes * 60)))
      } else {
        await card.update(last)
      }
    }
  }

  static func end() async {
    for card in Activity<RunActivityAttributes>.activities {
      await card.end(nil, dismissalPolicy: .immediate)
    }
  }

  private static func content(
    of state: RunCardState,
    canGoStale: Bool = true
  ) -> ActivityContent<RunActivityAttributes.ContentState> {
    ActivityContent(
      state: RunActivityAttributes.ContentState(
        startedAt: Date(timeIntervalSince1970: state.startedAtMs / 1000),
        elapsedSeconds: state.elapsedSeconds,
        distance: state.distance,
        pace: state.pace,
        tiles: state.tiles,
        hint: state.hint,
        progress: state.progress,
        isLoopClosed: state.isLoopClosed,
        isPaused: state.isPaused,
        isOffline: state.isOffline,
        canEnd: state.canEnd,
        colors: state.colors,
        isMap: state.isMap,
        picture: state.picture,
        title: state.title,
        action: state.action
      ),
      // A paused run may rest for as long as it likes.
      staleDate: state.isPaused || !canGoStale ? nil : Date().addingTimeInterval(staleAfter)
    )
  }
}

/// Turns the shapes from services/runCardMap.ts into a picture. Core Graphics
/// also draws while the iPhone is locked, which Apple's own map pictures don't.
private enum CardMapPainter {
  /// The card may still show the one before the newest.
  private static let kept = 2

  static func save(_ map: CardMapDrawing) throws -> String? {
    guard let folder = RunCardPictures.folder, map.width > 0, map.height > 0 else { return nil }
    let files = FileManager.default
    try files.createDirectory(at: folder, withIntermediateDirectories: true)

    let name = "map-\(Int(Date().timeIntervalSince1970 * 1000)).jpg"
    guard let jpeg = draw(map).jpegData(compressionQuality: 0.9) else { return nil }
    // The card has to open it while the iPhone is locked.
    try jpeg.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])

    let old = try files.contentsOfDirectory(atPath: folder.path).sorted().dropLast(kept)
    for file in old { try? files.removeItem(at: folder.appendingPathComponent(file)) }
    return name
  }

  private static func draw(_ map: CardMapDrawing) -> UIImage {
    let size = CGSize(width: map.width, height: map.height)
    let format = UIGraphicsImageRendererFormat()
    // Never more pixels than the card has, or iOS refuses to show it.
    format.scale = 3
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      let canvas = context.cgContext
      canvas.setFillColor(color(map.ground).cgColor)
      canvas.fill(CGRect(origin: .zero, size: size))
      canvas.setLineCap(.round)
      canvas.setLineJoin(.round)
      for shape in map.shapes {
        let path = CGMutablePath()
        for line in shape.lines where line.count >= 4 {
          path.move(to: CGPoint(x: line[0], y: line[1]))
          for i in stride(from: 2, to: line.count - 1, by: 2) {
            path.addLine(to: CGPoint(x: line[i], y: line[i + 1]))
          }
        }
        canvas.addPath(path)
        let paint = color(shape.color, opacity: shape.opacity).cgColor
        if shape.lineWidth > 0 {
          canvas.setStrokeColor(paint)
          canvas.setLineWidth(CGFloat(shape.lineWidth))
          canvas.strokePath()
        } else {
          canvas.setFillColor(paint)
          canvas.fillPath()
        }
      }
    }
  }

  /// "#4FC3F7"
  private static func color(_ hex: String, opacity: Double = 1) -> UIColor {
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0xFFFFFF
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: CGFloat(opacity)
    )
  }
}
