import Foundation

func ledgerCalendar(_ identifier: String?) -> Calendar {
    guard let identifier, let zone = TimeZone(identifier: identifier) else { return .current }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar
}
