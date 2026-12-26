import ActivityKit
import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// The colors of constants/theme.ts.
private let mint = Color(red: 0.435, green: 0.839, blue: 0.890)
private let peach = Color(red: 0.969, green: 0.769, blue: 0.541)
private let blush = Color(red: 1, green: 0.624, blue: 0.620)
private let ground = Color(red: 0.059, green: 0.059, blue: 0.059)
private let mapGround = Color(red: 0.102, green: 0.114, blue: 0.125)
private let muted = Color(red: 0.639, green: 0.639, blue: 0.667)

/// Small hexagons on the way back to the start. The same in services/liveRunActivity.ts.
private let trailSteps = 16
/// The same in services/runCardMap.ts.
private let mapSize = CGSize(width: 150, height: 130)

private typealias RunState = RunActivityAttributes.ContentState

extension RunActivityAttributes.ContentState {
  fileprivate var isOver: Bool { !title.isEmpty }

  /// Peach while the run waits, otherwise the runner's own tiles.
  fileprivate var tileFill: LinearGradient {
    let own = colors.compactMap { hexNumber($0) }.map { color($0) }
    let shown = isPaused && !isOver ? [peach] : (own.isEmpty ? [mint] : own)
    return LinearGradient(
      colors: shown.count == 1 ? [shown[0], shown[0]] : shown,
      startPoint: .topLeading,
      endPoint: .bottomTrailing
    )
  }

  /// Black or white, whichever is easier to read on the runner's tiles.
  fileprivate var tileInk: Color {
    guard !isPaused || isOver, colors.count == 1, let value = hexNumber(colors[0]) else { return ground }
    let brightness = 0.299 * channel(value, 16) + 0.587 * channel(value, 8) + 0.114 * channel(value, 0)
    return brightness > 0.45 ? ground : .white
  }

  /// "3.4", for the smallest place in the Dynamic Island.
  fileprivate var shortDistance: String { String(distance.dropLast()) }
}

/// "#4FC3F7"
private func hexNumber(_ hex: String) -> UInt32? { UInt32(hex.dropFirst(), radix: 16) }
private func channel(_ value: UInt32, _ shift: UInt32) -> Double { Double((value >> shift) & 0xFF) / 255 }
private func color(_ value: UInt32) -> Color {
  Color(red: channel(value, 16), green: channel(value, 8), blue: channel(value, 0))
}

@main
struct LiveRunWidgets: WidgetBundle {
  var body: some Widget {
    LiveRunWidget()
  }
}

struct LiveRunWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RunActivityAttributes.self) { context in
      LockScreenCard(run: context.state, isStale: context.isStale)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          TileBadge(run: context.state, size: 50)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          RoundButtons(run: context.state, isStale: context.isStale, size: 44)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(alignment: .leading, spacing: 0) {
            Distance(run: context.state, size: 32)
            TimeAndPace(run: context.state, isStale: context.isStale, size: 14)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Trail(run: context.state)
            Hint(run: context.state, isStale: context.isStale, size: 14)
          }
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        TileBadge(run: context.state, size: 24, hasWord: false)
      } compactTrailing: {
        Text("\(context.state.distance) km")
          .font(.system(size: 14, weight: .semibold))
          .monospacedDigit()
          .foregroundColor(context.state.isPaused ? peach : mint)
      } minimal: {
        ZStack {
          Hexagon().stroke(Color.white.opacity(0.22), style: StrokeStyle(lineWidth: 2.5, lineJoin: .round))
          Hexagon()
            .trim(from: 0, to: CGFloat(context.state.progress) / CGFloat(trailSteps))
            .stroke(context.state.tileFill, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
          Text(context.state.shortDistance)
            .font(.system(size: 9, weight: .bold))
            .monospacedDigit()
            .minimumScaleFactor(0.6)
            .lineLimit(1)
            .padding(.horizontal, 3)
        }
        .padding(2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(context.state.distance) kilometres")
      }
      .keylineTint(mint)
    }
  }
}

// MARK: - Lock screen

private struct LockScreenCard: View {
  let run: RunState
  let isStale: Bool
  /// An iPhone whose screen never turns off shows the card like this while it's locked.
  @Environment(\.isLuminanceReduced) private var isDimmed

  var body: some View {
    Group {
      if run.isMap {
        MapCard(run: run, isStale: isStale, isDimmed: isDimmed)
      } else {
        TrailCard(run: run, isStale: isStale, isDimmed: isDimmed)
      }
    }
    .foregroundColor(.white)
    .opacity(isDimmed ? 0.65 : 1)
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .frame(maxWidth: .infinity)
    .background(
      LinearGradient(
        colors: [mint.opacity(isGlowing ? 0.34 : 0), mint.opacity(isGlowing ? 0.06 : 0)],
        startPoint: .top,
        endPoint: .bottom
      )
    )
    .activityBackgroundTint(isDimmed ? .black : ground)
  }

  private var isGlowing: Bool { run.isLoopClosed && !run.isPaused && !isStale && !isDimmed }
}

/// The look everyone has.
private struct TrailCard: View {
  let run: RunState
  let isStale: Bool
  let isDimmed: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 11) {
        TileBadge(run: run, size: 62)
        VStack(alignment: .leading, spacing: 0) {
          if run.isOver { EndTitle(run: run) }
          Distance(run: run, size: run.isOver ? 34 : 42)
          TimeAndPace(run: run, isStale: isStale, size: 15)
        }
        Spacer(minLength: 0)
        if !isDimmed { RoundButtons(run: run, isStale: isStale, size: 48) }
      }
      if !run.isOver {
        Trail(run: run)
        Hint(run: run, isStale: isStale, size: 14)
      } else if !run.action.isEmpty {
        EndAction(run: run)
      }
    }
  }
}

/// The Premium look: the same run, with a map of it.
private struct MapCard: View {
  let run: RunState
  let isStale: Bool
  let isDimmed: Bool

  var body: some View {
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 6) {
        if run.isOver { EndTitle(run: run) }
        HStack(spacing: 8) {
          TileBadge(run: run, size: 44)
          VStack(alignment: .leading, spacing: 0) {
            Distance(run: run, size: 27)
            TimeAndPace(run: run, isStale: isStale, size: 13, unit: "/km")
          }
        }
        Spacer(minLength: 0)
        if !run.isOver {
          Hint(run: run, isStale: isStale, size: 13)
          if !isDimmed { WideButtons(run: run, isStale: isStale) }
        } else if !run.action.isEmpty {
          EndAction(run: run)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      RunMap(run: run)
    }
    .frame(height: mapSize.height)
  }
}

private struct RunMap: View {
  let run: RunState

  var body: some View {
    ZStack(alignment: .bottomLeading) {
      mapGround
      if let picture {
        Image(uiImage: picture)
          .resizable()
          .scaledToFill()
        // The map data is free, as long as this is on it.
        Text("© OpenStreetMap")
          .font(.system(size: 7))
          .foregroundColor(.white.opacity(0.6))
          .padding(.leading, 7)
          .padding(.bottom, 4)
      } else {
        Image(systemName: "map")
          .font(.system(size: 26))
          .foregroundColor(muted)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .frame(width: mapSize.width, height: mapSize.height)
    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    .overlay(
      RoundedRectangle(cornerRadius: 14, style: .continuous)
        .strokeBorder(run.isLoopClosed ? mint : Color.white.opacity(0.14), lineWidth: run.isLoopClosed ? 2 : 1)
    )
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Map of your run")
  }

  private var picture: UIImage? {
    guard !run.picture.isEmpty, let folder = RunCardPictures.folder else { return nil }
    return UIImage(contentsOfFile: folder.appendingPathComponent(run.picture).path)
  }
}

// MARK: - Parts

/// The shape of a tile, standing on a corner. Starts at the top and goes clockwise.
private struct Hexagon: Shape {
  func path(in rect: CGRect) -> Path {
    let radius = min(rect.height / 2, rect.width / CGFloat(3).squareRoot())
    var path = Path()
    for corner in 0..<6 {
      let angle = CGFloat(corner) * .pi / 3 - .pi / 2
      let point = CGPoint(x: rect.midX + radius * cos(angle), y: rect.midY + radius * sin(angle))
      if corner == 0 { path.move(to: point) } else { path.addLine(to: point) }
    }
    path.closeSubpath()
    return path
  }
}

private struct TileBadge: View {
  let run: RunState
  let size: CGFloat
  var hasWord = true

  var body: some View {
    ZStack {
      Hexagon().fill(run.tileFill)
      // Rounds the corners.
      Hexagon().stroke(run.tileFill, style: StrokeStyle(lineWidth: size * 0.08, lineJoin: .round))
      VStack(spacing: -1) {
        Text("\(run.tiles)")
          .font(.system(size: size * (hasWord ? 0.38 : 0.5), weight: .bold))
          .monospacedDigit()
        if hasWord {
          Text(run.tiles == 1 ? "tile" : "tiles")
            .font(.system(size: max(9, size * 0.17), weight: .semibold))
        }
      }
      .foregroundColor(run.tileInk)
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .padding(.horizontal, size * 0.1)
    }
    .padding(size * 0.04)
    .frame(width: size, height: size * 1.1)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(run.tiles == 1 ? "1 tile crossed" : "\(run.tiles) tiles crossed")
  }
}

private struct Distance: View {
  let run: RunState
  let size: CGFloat

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 3) {
      Text(run.distance)
        .font(.system(size: size, weight: .bold))
        .monospacedDigit()
      Text("km")
        .font(.system(size: size * 0.42, weight: .semibold))
        .foregroundColor(muted)
    }
    .lineLimit(1)
    .minimumScaleFactor(0.6)
    .accessibilityElement(children: .combine)
  }
}

/// One text, because a clock next to another text takes all the room it can get.
private struct TimeAndPace: View {
  let run: RunState
  let isStale: Bool
  let size: CGFloat
  var unit = " per km"

  var body: some View {
    (time.fontWeight(.semibold)
      + Text("  ·  ").foregroundColor(muted)
      + Text(run.pace).fontWeight(.semibold)
      + Text(unit).foregroundColor(muted))
      .font(.system(size: size))
      .monospacedDigit()
      .lineLimit(1)
      .minimumScaleFactor(0.65)
  }

  /// Counts by itself while the run goes on, so the app doesn't have to send every second.
  private var time: Text {
    if run.isPaused || run.isOver || isStale { return Text(clock(run.elapsedSeconds)) }
    return Text(timerInterval: run.startedAt...run.startedAt.addingTimeInterval(24 * 60 * 60), countsDown: false)
  }
}

/// Fills up on the way back to the start. The flag is the closed loop.
private struct Trail: View {
  let run: RunState

  var body: some View {
    HStack(spacing: 0) {
      ForEach(0..<trailSteps, id: \.self) { step in
        Group {
          if step < run.progress {
            Hexagon().fill(run.tileFill)
          } else {
            Hexagon().fill(Color.white.opacity(0.18))
          }
        }
        .frame(width: 13, height: 15)
        .frame(maxWidth: .infinity)
      }
      Image(systemName: "flag.fill")
        .font(.system(size: 13))
        .foregroundColor(run.isLoopClosed ? mint : .white)
        .frame(width: 20)
    }
    .frame(height: 16)
    .accessibilityHidden(true)
  }
}

private struct Hint: View {
  let run: RunState
  let isStale: Bool
  let size: CGFloat

  var body: some View {
    HStack(spacing: 5) {
      Image(systemName: icon)
      Text(isStale ? "Open ZoneRuns to check" : run.hint)
    }
    .font(.system(size: size, weight: .semibold))
    .foregroundColor(tint)
    .lineLimit(1)
    .minimumScaleFactor(0.7)
    .accessibilityElement(children: .combine)
  }

  private var icon: String {
    if isStale || run.isOffline { return "exclamationmark.triangle.fill" }
    if run.isPaused { return "pause.fill" }
    return run.isLoopClosed ? "checkmark.circle.fill" : "arrow.clockwise"
  }

  private var tint: Color {
    if isStale || run.isPaused { return peach }
    return run.isLoopClosed ? mint : .white
  }
}

private struct EndTitle: View {
  let run: RunState

  var body: some View {
    Text(run.title)
      .font(.system(size: 14, weight: .semibold))
      .foregroundColor(mint)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
  }
}

/// Looks like a button, but the whole card opens the app.
private struct EndAction: View {
  let run: RunState

  var body: some View {
    Text(run.action)
      .font(.system(size: run.isMap ? 13 : 15, weight: .bold))
      .foregroundColor(ground)
      .multilineTextAlignment(.center)
      .lineLimit(run.isMap ? 2 : 1)
      .minimumScaleFactor(0.8)
      .padding(.horizontal, 10)
      .frame(maxWidth: .infinity)
      .frame(height: 42)
      .background(Capsule().fill(mint))
  }
}

// MARK: - Buttons
// They need iOS 17. Before that the card only says when the run is paused.

private enum RunButton: CaseIterable {
  case end, resume, pause

  func isShown(for run: RunState, isStale: Bool) -> Bool {
    if isStale || run.isOver { return false }
    switch self {
    case .end: return run.canEnd
    // Without internet the run goes on by itself, once that's back.
    case .resume: return run.isPaused && !run.isOffline
    case .pause: return !run.isPaused
    }
  }

  var label: String {
    switch self {
    case .end: return "End"
    case .resume: return "Resume"
    case .pause: return "Pause"
    }
  }

  var icon: String {
    switch self {
    case .end: return "stop.fill"
    case .resume: return "play.fill"
    case .pause: return "pause.fill"
    }
  }

  var ink: Color {
    switch self {
    case .end: return blush
    case .resume: return ground
    case .pause: return .white
    }
  }

  var fill: Color { self == .resume ? peach : Color.white.opacity(0.16) }
}

@available(iOS 17.0, *)
private struct Tappable<Content: View>: View {
  let button: RunButton
  @ViewBuilder let content: () -> Content

  var body: some View {
    Group {
      switch button {
      case .end: Button(intent: EndRunIntent(), label: content)
      case .resume: Button(intent: ResumeRunIntent(), label: content)
      case .pause: Button(intent: PauseRunIntent(), label: content)
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel("\(button.label) run")
  }
}

private struct RoundButtons: View {
  let run: RunState
  let isStale: Bool
  let size: CGFloat

  var body: some View {
    if #available(iOS 17.0, *) {
      HStack(spacing: 8) {
        ForEach(RunButton.allCases.filter { $0.isShown(for: run, isStale: isStale) }, id: \.self) { button in
          Tappable(button: button) {
            Image(systemName: button.icon)
              .font(.system(size: size * 0.4, weight: .semibold))
              .foregroundColor(button.ink)
              .frame(width: size, height: size)
              .background(Circle().fill(button.fill))
          }
        }
      }
    }
  }
}

private struct WideButtons: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    if #available(iOS 17.0, *) {
      HStack(spacing: 6) {
        ForEach(RunButton.allCases.filter { $0.isShown(for: run, isStale: isStale) }, id: \.self) { button in
          Tappable(button: button) {
            HStack(spacing: 5) {
              Image(systemName: button.icon)
              Text(button.label)
            }
            .font(.system(size: 14, weight: .semibold))
            .foregroundColor(button.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 10)
            .frame(maxWidth: button == .end ? nil : .infinity)
            .frame(height: 44)
            .background(Capsule().fill(button.fill))
          }
        }
      }
    }
  }
}

/// "38:21" or "1:02:09"
private func clock(_ seconds: Int) -> String {
  let hours = seconds / 3600
  let minutes = (seconds % 3600) / 60
  return hours > 0
    ? String(format: "%d:%02d:%02d", hours, minutes, seconds % 60)
    : String(format: "%d:%02d", minutes, seconds % 60)
}
