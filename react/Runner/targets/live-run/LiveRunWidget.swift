import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The colors of constants/theme.ts.
private let mint = Color(red: 0.435, green: 0.839, blue: 0.890)
private let peach = Color(red: 0.969, green: 0.769, blue: 0.541)
private let ground = Color(red: 0.059, green: 0.059, blue: 0.059)
private let muted = Color(red: 0.639, green: 0.639, blue: 0.667)

private typealias RunState = RunActivityAttributes.ContentState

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
        .activityBackgroundTint(ground)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Distance(run: context.state, size: 30)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          PauseButton(run: context.state, isStale: context.isStale)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 8) {
            Stats(run: context.state, isStale: context.isStale)
            Hint(run: context.state, isStale: context.isStale)
          }
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        HStack(spacing: 3) {
          Image(systemName: context.state.isPaused ? "pause.fill" : "hexagon.fill")
            .foregroundColor(context.state.isPaused ? peach : mint)
          Text("\(context.state.tiles)")
            .monospacedDigit()
        }
        .font(.system(size: 14, weight: .semibold))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(context.state.isPaused ? "Run paused" : tilesLabel(context.state.tiles))
      } compactTrailing: {
        Text("\(context.state.distance) km")
          .font(.system(size: 14, weight: .semibold))
          .monospacedDigit()
      } minimal: {
        Text(context.state.distance)
          .font(.system(size: 12, weight: .semibold))
          .monospacedDigit()
          .minimumScaleFactor(0.6)
          .foregroundColor(context.state.isPaused ? peach : mint)
      }
      .keylineTint(mint)
    }
  }
}

private struct LockScreenCard: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .center) {
        Distance(run: run, size: 38)
        Spacer(minLength: 8)
        PauseButton(run: run, isStale: isStale)
      }
      Stats(run: run, isStale: isStale)
      Hint(run: run, isStale: isStale)
    }
    .foregroundColor(.white)
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
  }
}

private struct Distance: View {
  let run: RunState
  let size: CGFloat

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 4) {
      Text(run.distance)
        .font(.system(size: size, weight: .bold))
        .monospacedDigit()
      Text("km")
        .font(.system(size: size * 0.42, weight: .semibold))
        .foregroundColor(muted)
    }
    .lineLimit(1)
    .minimumScaleFactor(0.7)
  }
}

private struct Stats: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      Stat(label: "time") { RunClock(run: run, isStale: isStale) }
      Stat(label: "per km") { Text(run.pace) }
      Stat(label: run.tiles == 1 ? "tile crossed" : "tiles crossed") { Text("\(run.tiles)") }
    }
  }
}

private struct Stat<Value: View>: View {
  let label: String
  @ViewBuilder let value: () -> Value

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      value()
        .font(.system(size: 18, weight: .semibold))
        .monospacedDigit()
      Text(label)
        .font(.system(size: 12))
        .foregroundColor(muted)
    }
    .lineLimit(1)
    .minimumScaleFactor(0.8)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

/// Counts by itself while the run goes on, so the app doesn't have to send every second.
private struct RunClock: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    if run.isPaused || isStale {
      Text(clock(run.elapsedSeconds))
    } else {
      Text(timerInterval: run.startedAt...run.startedAt.addingTimeInterval(24 * 60 * 60), countsDown: false)
    }
  }
}

private struct Hint: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: icon)
      Text(isStale ? "Open ZoneRuns to check your run" : run.hint)
    }
    .font(.system(size: 14, weight: .semibold))
    .foregroundColor(run.isLoopClosed && !isStale ? mint : .white)
    .lineLimit(1)
    .minimumScaleFactor(0.8)
    .accessibilityElement(children: .combine)
  }

  private var icon: String {
    if isStale { return "exclamationmark.triangle.fill" }
    return run.isLoopClosed ? "checkmark.circle.fill" : "arrow.clockwise"
  }
}

/// Buttons on a card need iOS 17. Before that it only says when the run is paused.
private struct PauseButton: View {
  let run: RunState
  let isStale: Bool

  var body: some View {
    if isStale {
      EmptyView()
    } else if #available(iOS 17.0, *) {
      if run.isPaused {
        Button(intent: ResumeRunIntent()) { PauseLabel(text: "Resume", icon: "play.fill", isFilled: true) }
          .buttonStyle(.plain)
      } else {
        Button(intent: PauseRunIntent()) { PauseLabel(text: "Pause", icon: "pause.fill", isFilled: false) }
          .buttonStyle(.plain)
      }
    } else if run.isPaused {
      PauseLabel(text: "Paused", icon: "pause.fill", isFilled: true)
    }
  }
}

private struct PauseLabel: View {
  let text: String
  let icon: String
  let isFilled: Bool

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: icon)
      Text(text)
    }
    .font(.system(size: 15, weight: .semibold))
    .foregroundColor(isFilled ? ground : .white)
    .lineLimit(1)
    .padding(.horizontal, 14)
    .frame(height: 44)
    .background(Capsule().fill(isFilled ? peach : Color.white.opacity(0.16)))
  }
}

private func tilesLabel(_ tiles: Int) -> String {
  tiles == 1 ? "1 tile crossed" : "\(tiles) tiles crossed"
}

/// "38:21" or "1:02:09"
private func clock(_ seconds: Int) -> String {
  let hours = seconds / 3600
  let minutes = (seconds % 3600) / 60
  return hours > 0
    ? String(format: "%d:%02d:%02d", hours, minutes, seconds % 60)
    : String(format: "%d:%02d", minutes, seconds % 60)
}
