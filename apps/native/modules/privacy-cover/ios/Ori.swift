import ImageIO
import UIKit

/// Ori hugging the padlock. She starts as a still, so the cover never waits for a picture, and moves once at a time.
final class Ori: UIView {
  enum Move: String, CaseIterable {
    case squeeze, no, unlock
  }

  static let side: CGFloat = 150

  private struct Frames {
    let images: [CGImage]
    let seconds: Double
  }

  private static let queue = DispatchQueue(label: "app.outlayr.ori", qos: .userInitiated)
  private static let light = still(dark: false)
  private static let dark = still(dark: true)

  private var isDark = false
  private var frames: [Move: Frames] = [:]
  /// Counts the loads, so one that is overtaken brings nothing back. Nil when none is under way.
  private var load: Int?
  private var loads = 0
  /// Asked for before its frames were there.
  private var waiting: Move?

  /// Off the main thread, long before the first cover.
  static func preload() {
    queue.async { _ = (light, dark) }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    layer.contentsGravity = .resizeAspect
    layer.contents = Self.light
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  func paint(dark: Bool) {
    guard dark != isDark else { return }
    isDark = dark
    rest()
  }

  func prepare() {
    guard load == nil, frames.isEmpty, !UIAccessibility.isReduceMotionEnabled else { return }
    loads += 1
    let load = loads, dark = isDark
    self.load = load
    Self.queue.async { [weak self] in
      let loaded = Dictionary(uniqueKeysWithValues: Move.allCases.map { ($0, Self.load($0, dark: dark)) })
      DispatchQueue.main.async {
        guard let self, self.load == load else { return }
        self.load = nil
        self.frames = loaded
        if let move = self.waiting { self.play(move) }
      }
    }
  }

  func play(_ move: Move) {
    guard !UIAccessibility.isReduceMotionEnabled else { return }
    guard let frames = frames[move], let last = frames.images.last else {
      waiting = move
      return prepare()
    }
    waiting = nil
    let animation = CAKeyframeAnimation(keyPath: "contents")
    animation.values = frames.images
    animation.calculationMode = .discrete
    animation.duration = frames.seconds
    layer.add(animation, forKey: "move")
    layer.contents = last
  }

  /// Back to the still. The frames are large, so they go as the app leaves.
  func rest() {
    frames = [:]
    load = nil
    waiting = nil
    layer.removeAnimation(forKey: "move")
    layer.contents = isDark ? Self.dark : Self.light
  }

  private static func source(_ name: String, dark: Bool) -> CGImageSource? {
    let bundle = Bundle(for: Ori.self).url(forResource: "PrivacyCover", withExtension: "bundle").flatMap(Bundle.init)
    let url = bundle?.url(forResource: "ori-\(name)\(dark ? "-dark" : "")", withExtension: "webp")
    return url.flatMap { CGImageSourceCreateWithURL($0 as CFURL, nil) }
  }

  private static let now = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary

  private static func still(dark: Bool) -> CGImage? {
    source("still", dark: dark).flatMap { CGImageSourceCreateImageAtIndex($0, 0, now) }
  }

  private static func load(_ move: Move, dark: Bool) -> Frames {
    guard let source = source(move.rawValue, dark: dark) else { return Frames(images: [], seconds: 0) }
    let count = CGImageSourceGetCount(source)
    let seconds = (0..<count).reduce(0.0) { sum, i in
      let all = CGImageSourceCopyPropertiesAtIndex(source, i, nil) as? [CFString: Any]
      let webp = all?[kCGImagePropertyWebPDictionary] as? [CFString: Any]
      return sum + (webp?[kCGImagePropertyWebPUnclampedDelayTime] as? Double ?? 0)
    }
    return Frames(images: (0..<count).compactMap { CGImageSourceCreateImageAtIndex(source, $0, now) }, seconds: seconds)
  }
}
