import Combine
import SwiftUI

struct TodayView: View {
    let snapshot: WatchSnapshot
    let unsynced: [WatchWrite]
    let onLog: () -> Void
    @Environment(\.isLuminanceReduced) private var dimmed
    @State private var day = Date()

    private var calendar: Calendar { ledgerCalendar(snapshot.timeZone) }

    private struct DayGroup: Identifiable {
        let header: String?
        var entries: [WatchSnapshot.Entry]
        var id: String { header ?? "" }
    }

    var body: some View {
        let fresh = snapshot.isFromToday
        let now = Date().timeIntervalSince1970 * 1000
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Kicker(fresh ? "\(snapshot.todayLabel) · \(snapshot.dateLabel)" : snapshot.todayLabel)
                HStack(spacing: 8) {
                    Text(total(fresh: fresh))
                        .font(Grid.mono(40, medium: true))
                        .foregroundStyle(Grid.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.35)
                        .contentTransition(.numericText())
                        .privacySensitive()
                    Spacer(minLength: 4)
                    Button(action: onLog) {
                        Image(systemName: "plus")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(Grid.inkOnPaper)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(Grid.paper))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Log expense"))
                }
                Hairline()
                if snapshot.budget.isCurrent(at: now) {
                    BudgetBlock(
                        budget: snapshot.budget,
                        elapsed: snapshot.budget.elapsed(at: now, publishedAt: snapshot.publishedAt),
                        spent: snapshot.labels.spent
                    )
                } else if !snapshot.budget.present, fresh, let week = snapshot.week {
                    WeekBars(
                        week: week.addingToday(pendingToday),
                        title: snapshot.labels.week ?? "",
                        average: snapshot.labels.average ?? ""
                    )
                }
                entries
            }
            .padding(.horizontal, 6)
            .animation(.snappy, value: snapshot.todaySpent)
            .animation(.snappy, value: unsynced.map(\.id))
        }
        .redacted(reason: dimmed ? .privacy : [])
        .id(calendar.startOfDay(for: day))
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in
            day = Date()
        }
        .task(id: snapshot.timeZone) {
            guard snapshot.timeZone != nil else { return }
            while let midnight = calendar.dateInterval(of: .day, for: Date())?.end {
                do {
                    try await Task.sleep(for: .seconds(midnight.timeIntervalSinceNow))
                } catch {
                    return
                }
                day = Date()
            }
        }
    }

    private var pendingToday: Double {
        unsynced
            .filter { !$0.income && calendar.isDateInToday(Date(timeIntervalSince1970: $0.date / 1000)) }
            .reduce(0) { $0 + $1.amount }
    }

    private func total(fresh: Bool) -> String {
        let pending = pendingToday
        guard pending > 0, let base = fresh ? snapshot.week?.days.last?.value : 0 else {
            return fresh ? snapshot.todaySpent : snapshot.zeroSpent
        }
        return snapshot.money.format(units: Int(((base + pending) * Double(snapshot.money.scale)).rounded()))
    }

    @ViewBuilder
    private var entries: some View {
        if unsynced.isEmpty, snapshot.entries.isEmpty {
            Text(snapshot.labels.empty)
                .font(.system(size: 15))
                .foregroundStyle(Grid.muted)
                .padding(.top, 4)
        }
        VStack(alignment: .leading, spacing: 0) {
            if !unsynced.isEmpty || !snapshot.entries.isEmpty {
                Hairline()
            }
            ForEach(Array(unsynced.enumerated()), id: \.element.id) { index, write in
                EntryRow(
                    emoji: category(write.categoryId)?.emoji ?? "",
                    color: category(write.categoryId)?.color ?? "",
                    title: write.category,
                    amount: snapshot.money.format(units: Int((write.amount * Double(snapshot.money.scale)).rounded())),
                    income: write.income,
                    latest: index == 0
                )
            }
            ForEach(groups) { group in
                if let header = group.header {
                    Kicker(header).padding(.top, 10).padding(.bottom, 2)
                }
                ForEach(group.entries) { entry in
                    EntryRow(
                        emoji: entry.emoji,
                        color: entry.color,
                        title: entry.note.isEmpty ? entry.category ?? "" : entry.note,
                        amount: entry.amount,
                        income: entry.income,
                        latest: false
                    )
                }
            }
        }
        .padding(.top, 4)
    }

    private func category(_ id: String) -> WatchSnapshot.Category? {
        snapshot.categories.first { $0.id == id }
    }

    private func dayHeader(_ entry: WatchSnapshot.Entry) -> String? {
        guard let at = entry.at else { return entry.day }
        let date = Date(timeIntervalSince1970: at / 1000)
        if calendar.isDateInToday(date) { return nil }
        if calendar.isDateInYesterday(date) { return snapshot.labels.yesterday ?? entry.day }
        return entry.date ?? entry.day
    }

    private var groups: [DayGroup] {
        var result: [DayGroup] = []
        for entry in snapshot.entries {
            let header = dayHeader(entry)
            if let last = result.last, last.header == header {
                result[result.count - 1].entries.append(entry)
            } else {
                result.append(DayGroup(header: header, entries: [entry]))
            }
        }
        return result
    }
}

struct BudgetBlock: View {
    let budget: WatchSnapshot.Budget
    let elapsed: Double
    let spent: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(budget.remaining)
                    .font(Grid.mono(24))
                    .foregroundStyle(budget.over ? Grid.over : Grid.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .privacySensitive()
                Spacer(minLength: 4)
                Text(budget.remainingCaption)
                    .font(.system(size: 15))
                    .foregroundStyle(Grid.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .multilineTextAlignment(.trailing)
            }
            PaceBar(spent: budget.spentFraction, elapsed: elapsed, over: budget.over)
            Text("\(budget.percent) \(spent) · \(budget.isOverall ? budget.periodLabel : budget.name)")
                .font(.system(size: 13))
                .foregroundStyle(Grid.muted)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.vertical, 4)
    }
}

struct WeekBars: View {
    let week: WatchSnapshot.Week
    let title: String
    let average: String

    private let height: CGFloat = 48
    private let maxSegments = 10

    private func segmentCount(_ value: Double) -> Int {
        min(max(Int((value / peak * Double(maxSegments)).rounded()), 1), maxSegments)
    }

    private var peak: Double {
        max(week.days.map(\.value).max() ?? 0, 0.01)
    }

    private var mean: Double {
        week.days.isEmpty ? 0 : week.days.map(\.value).reduce(0, +) / Double(week.days.count)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(title)
                    .font(.system(size: 13))
                    .foregroundStyle(Grid.muted)
                    .lineLimit(1)
                Spacer(minLength: 4)
                Text(average)
                    .font(.system(size: 13))
                    .foregroundStyle(Grid.muted)
                    .lineLimit(1)
                Text(week.average)
                    .font(Grid.mono(13))
                    .foregroundStyle(Grid.ink)
                    .lineLimit(1)
                    .privacySensitive()
            }
            HStack(alignment: .bottom, spacing: 5) {
                ForEach(Array(week.days.enumerated()), id: \.offset) { index, day in
                    let today = index == week.days.count - 1
                    VStack(spacing: 2) {
                        ForEach(0..<segmentCount(day.value), id: \.self) { _ in
                            Rectangle()
                                .fill(today ? Grid.accent : Grid.bar)
                                .frame(maxWidth: .infinity)
                                .frame(height: 3)
                        }
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: height, alignment: .bottom)
            .overlay(alignment: .bottom) {
                Line()
                    .stroke(Grid.ghost, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                    .frame(height: 1)
                    .offset(y: 1 - CGFloat(segmentCount(mean)) * 5)
            }
            HStack(spacing: 5) {
                ForEach(Array(week.days.enumerated()), id: \.offset) { index, day in
                    Text(day.label)
                        .font(Grid.mono(11))
                        .foregroundStyle(index == week.days.count - 1 ? Grid.ink : Grid.muted)
                        .frame(maxWidth: .infinity)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

private struct Line: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.midY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        }
    }
}

struct PaceBar: View {
    let spent: Double
    let elapsed: Double
    let over: Bool

    private let count = 28

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                HStack(spacing: 2) {
                    ForEach(0..<count, id: \.self) { index in
                        RoundedRectangle(cornerRadius: 1)
                            .fill(fill(index))
                            .frame(maxWidth: .infinity)
                            .frame(height: 10)
                    }
                }
                .frame(height: 10)
                Rectangle()
                    .fill(Grid.ink)
                    .frame(width: 2, height: 16)
                    .offset(x: geo.size.width * clamp(elapsed) - 1)
            }
            .frame(height: 16)
        }
        .frame(height: 16)
    }

    private func fill(_ index: Int) -> Color {
        guard Double(index) < (clamp(spent) * Double(count)).rounded(.down) else { return Grid.hairline }
        return over ? Grid.over : Grid.accent
    }

    private func clamp(_ value: Double) -> Double {
        min(max(value, 0), 1)
    }
}
