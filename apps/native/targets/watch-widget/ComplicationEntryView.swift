import SwiftUI
import WidgetKit

struct ComplicationEntryView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode

    let entry: ComplicationEntry

    private static let overColor = Color(red: 0.945, green: 0.471, blue: 0.475)

    private var snapshot: ComplicationSnapshot { entry.snapshot ?? .sample }
    private var budget: ComplicationSnapshot.Budget? { snapshot.activeBudget(at: entry.date) }

    private var remainingColor: Color {
        guard renderingMode == .fullColor, budget?.over == true else { return .primary }
        return Self.overColor
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular:
                circular
            case .accessoryRectangular:
                rectangular
            case .accessoryCorner:
                corner
            default:
                inline
            }
        }
        .redacted(reason: entry.snapshot == nil ? .placeholder : [])
        .containerBackground(for: .widget) { Color.clear }
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            if let budget {
                paceRing(budget, count: 20, width: 3)
                figureStack(compact(budget.remaining), budget.remainingCaption, color: remainingColor)
            } else {
                figureStack(compact(snapshot.todaySpent), snapshot.todayLabel, color: .primary)
            }
        }
        .padding(1.5)
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 3) {
            row(snapshot.todayLabel, snapshot.todaySpent, color: .primary, accent: budget == nil)
            if let budget {
                row(budget.remainingCaption, budget.remaining, color: remainingColor, accent: true)
                paceBar(budget)
            } else if let days = snapshot.week?.days, !days.isEmpty {
                weekBars(days.map(\.value))
            }
        }
    }

    private func weekBars(_ values: [Double]) -> some View {
        let peak = max(values.max() ?? 0, 0.01)
        return HStack(alignment: .bottom, spacing: 3) {
            ForEach(Array(values.enumerated()), id: \.offset) { index, value in
                let today = index == values.count - 1
                Rectangle()
                    .fill(Color.primary.opacity(today ? 1 : 0.35))
                    .frame(height: max(16 * value / peak, 1))
                    .frame(maxWidth: .infinity)
                    .widgetAccentable(today)
            }
        }
        .frame(height: 16, alignment: .bottom)
    }

    @ViewBuilder
    private var corner: some View {
        if let budget {
            // The curved label takes only text or a system gauge, so the segments sit in the corner disc.
            paceRing(budget, count: 12, width: 4)
                .padding(3)
                .widgetLabel {
                    Text("\(budget.remaining) \(budget.remainingCaption)")
                        .monospacedDigit()
                        .foregroundStyle(remainingColor)
                }
        } else {
            figure(compact(snapshot.todaySpent), size: 15, color: .primary)
                .widgetAccentable()
                .widgetLabel {
                    Text(snapshot.todayLabel)
                }
        }
    }

    @ViewBuilder
    private var inline: some View {
        if let budget {
            Text("\(snapshot.todaySpent) \(snapshot.todayLabel) · \(budget.remaining) \(budget.remainingCaption)")
                .monospacedDigit()
        } else {
            Text("\(snapshot.todaySpent) \(snapshot.todayLabel)")
                .monospacedDigit()
        }
    }

    /// A round slot fits about six characters, so a longer amount drops its minor units: $1,018.59 reads $1,018.
    private func compact(_ text: String) -> String {
        guard text.count > 6, let decimal = snapshot.money?.decimal, !decimal.isEmpty else { return text }
        var end = text.endIndex
        while let range = text.range(of: decimal, options: .backwards, range: text.startIndex..<end) {
            let before = range.lowerBound > text.startIndex ? text[text.index(before: range.lowerBound)] : nil
            // Only a separator between digits, so the dot in a symbol like "Bs." stays.
            if before?.isNumber == true, text[range.upperBound...].first?.isNumber == true {
                let whole = text[..<range.lowerBound]
                guard whole.contains(where: { $0.isNumber && $0 != "0" }) else { return text }
                return String(whole) + text[range.upperBound...].drop(while: \.isNumber)
            }
            end = range.lowerBound
        }
        return text
    }

    private func figure(_ text: String, size: CGFloat, color: Color) -> some View {
        Text(text)
            .font(.system(size: size, weight: .semibold, design: .monospaced))
            .monospacedDigit()
            .foregroundStyle(color)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }

    private func label(_ text: String, size: CGFloat, tracking: CGFloat) -> some View {
        Text(text)
            .font(.system(size: size, weight: .medium, design: .monospaced))
            .tracking(tracking)
            .foregroundStyle(.secondary)
            .lineLimit(1)
    }

    private func figureStack(_ value: String, _ caption: String, color: Color) -> some View {
        VStack(spacing: 1) {
            figure(value, size: 15, color: color)
                .widgetAccentable()
            label(caption, size: 8, tracking: 1)
        }
        .padding(.horizontal, 6)
    }

    private func row(_ labelText: String, _ value: String, color: Color, accent: Bool) -> some View {
        HStack(alignment: .firstTextBaseline) {
            label(labelText, size: 9, tracking: 1.2)
            Spacer(minLength: 4)
            figure(value, size: 14, color: color)
                .widgetAccentable(accent)
        }
    }

    /// The rectangular pace bar bent into a ring: whole segments only, plus a tick for time elapsed.
    private func paceRing(_ budget: ComplicationSnapshot.Budget, count: Int, width: CGFloat) -> some View {
        let filled = min(Int((budget.spent * Double(count)).rounded(.down)), count)
        let gap = 0.012
        return GeometryReader { geometry in
            let radius = min(geometry.size.width, geometry.size.height) / 2 - width / 2
            ZStack {
                ForEach(0..<count, id: \.self) { index in
                    let start = Double(index) / Double(count)
                    let segment = Circle()
                        .inset(by: width / 2)
                        .trim(from: start + gap, to: start + 1 / Double(count) - gap)
                        .stroke(style: StrokeStyle(lineWidth: width))
                        .rotationEffect(.degrees(-90))
                    if index < filled {
                        segment.foregroundStyle(Color.primary).widgetAccentable()
                    } else {
                        segment.foregroundStyle(Color.primary.opacity(0.2))
                    }
                }
                Rectangle()
                    .fill(Color.primary)
                    .frame(width: 1.5, height: width + 3)
                    .offset(y: -radius)
                    .rotationEffect(.degrees(360 * budget.elapsed))
            }
            .frame(width: geometry.size.width, height: geometry.size.height)
        }
    }

    private func paceBar(_ budget: ComplicationSnapshot.Budget) -> some View {
        GeometryReader { geometry in
            let count = 24
            ZStack(alignment: .leading) {
                HStack(spacing: 1.5) {
                    ForEach(0..<count, id: \.self) { index in
                        if Double(index) < (budget.spent * Double(count)).rounded(.down) {
                            Rectangle()
                                .fill(Color.primary)
                                .frame(maxWidth: .infinity)
                                .frame(height: 6)
                                .widgetAccentable()
                        } else {
                            Rectangle()
                                .fill(Color.primary.opacity(0.2))
                                .frame(maxWidth: .infinity)
                                .frame(height: 6)
                        }
                    }
                }
                .frame(height: 6)
                Rectangle()
                    .fill(Color.primary)
                    .frame(width: 1.5, height: 9)
                    .offset(x: geometry.size.width * budget.elapsed - 0.75)
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: 9)
    }
}

struct LogComplicationView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if family == .accessoryCorner {
                Image(systemName: "plus")
                    .font(.system(size: 22, weight: .semibold))
                    .widgetAccentable()
            } else {
                // The app's plus button: a solid disc with the plus cut out, so tinted faces keep it legible.
                ZStack {
                    Circle().fill(Color.primary)
                    Image(systemName: "plus")
                        .font(.system(size: 22, weight: .semibold))
                        .blendMode(.destinationOut)
                }
                .compositingGroup()
                .widgetAccentable()
                .padding(2)
            }
        }
        .widgetURL(URL(string: "outlayr-watch://log"))
        .containerBackground(for: .widget) { Color.clear }
    }
}
