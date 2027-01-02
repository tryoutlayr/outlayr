import Synchronization
import UIKit

/// One window above everything the app shows: sheets, alerts, menus and the keyboard. It holds the cover, and the app
/// lock on top of it, so nothing ever has to swap one for the other.
///
/// It decides on its own when to go up, because JavaScript may be frozen as the app leaves. It outlives a JavaScript
/// reload for the same reason.
final class PrivacyCover: NSObject {
  static let shared = PrivacyCover()

  /// Counts the times the app went away. The page is open for one of them, so an unlock that arrives after the next
  /// one opens nothing. Written on the main thread, read by JavaScript.
  let leave = Atomic<Int>(1)

  private var state = CoverState()
  private var settled = 0
  private var away = false
  private var onLeave: () -> Void = {}
  private var window: CoverWindow?
  private weak var lock: PrivacyLockView?
  private var typing = false

  private override init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(resigned), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(returned), name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardCame), name: UIResponder.keyboardWillShowNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardWent), name: UIResponder.keyboardWillHideNotification, object: nil)
  }

  /// A new JavaScript runtime starts locked. Until its lock is mounted there is no page to cover, and it may open on an
  /// error screen that must stay in reach.
  func begin(onLeave: @escaping () -> Void) {
    leave.add(1, ordering: .acquiringAndReleasing)
    DispatchQueue.main.async {
      self.onLeave = onLeave
      self.state = CoverState()
      self.refresh()
    }
  }

  func update(_ next: CoverState) {
    state = next
    if let openFor = next.openFor, openFor == leave.load(ordering: .acquiring) {
      settled = openFor
    }
    refresh()
  }

  func lockAppeared(_ view: PrivacyLockView) {
    lock = view
    refresh()
  }

  func lockLeft(_ view: PrivacyLockView) {
    guard lock === view else { return }
    lock = nil
    refresh()
  }

  // Before the app switcher takes its picture. Face ID, Control Center and Apple Pay come through here too, and end in
  // `returned` without a `left` in between, so they never ask for an unlock.
  @objc private func resigned() {
    away = true
    refresh()
  }

  @objc private func left() {
    leave.add(1, ordering: .acquiringAndReleasing)
    refresh()
    onLeave()
  }

  @objc private func returned() {
    away = false
    refresh()
  }

  @objc private func keyboardCame() { typing = true }

  @objc private func keyboardWent() { typing = false }

  private var locked: Bool {
    lock != nil || (state.armed && settled != leave.load(ordering: .acquiring))
  }

  private func refresh() {
    let scene = UIApplication.shared.connectedScenes.lazy.compactMap { $0 as? UIWindowScene }.first
    guard let scene, locked || (state.armed && away) else {
      if let window {
        window.handBackKeyboard()
        window.isHidden = true
        self.window = nil
      }
      silence(scene, false)
      return
    }
    if window?.windowScene !== scene {
      window = CoverWindow(windowScene: scene)
    }
    window?.show(state, lock: lock?.content, typing: typing)
    silence(scene, locked)
  }

  /// VoiceOver reads every window of the app, covered or not. A short trip leaves it alone, or it would lose its place.
  private func silence(_ scene: UIWindowScene?, _ silent: Bool) {
    for other in scene?.windows ?? [] where other !== window {
      other.accessibilityElementsHidden = silent
    }
  }
}

private final class CoverWindow: UIWindow {
  private let cover = CoverController()
  private weak var page: UIWindow?
  private var wasTyping = false

  override init(windowScene: UIWindowScene) {
    super.init(windowScene: windowScene)
    windowLevel = UIWindow.Level(.greatestFiniteMagnitude)
    rootViewController = cover
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  func show(_ state: CoverState, lock: UIView?, typing: Bool) {
    // For the clock and the battery: the theme picked in Outlayr can differ from the phone's.
    overrideUserInterfaceStyle = state.dark ? .dark : .light
    cover.show(state, lock: lock)
    guard isHidden else { return }
    isHidden = false
    takeKeyboard(typing: typing)
  }

  /// iOS draws the keyboard above every window, whatever its level, but only for the key window. The field under the cover
  /// keeps its focus, so its keyboard is back with the page.
  private func takeKeyboard(typing: Bool) {
    page = windowScene?.keyWindow
    wasTyping = typing
    UIView.performWithoutAnimation { makeKey() }
  }

  func handBackKeyboard() {
    guard isKeyWindow else { return }
    let page = page.flatMap { $0.isHidden ? nil : $0 } ?? windowScene?.windows.first { $0 !== self && !$0.isHidden }
    page?.makeKey()
    // A key window also gives focus back to a field on a page further down.
    if !wasTyping {
      page?.endEditing(true)
    }
  }
}

private final class CoverController: UIViewController {
  private let icon = UIImageView()

  override func viewDidLoad() {
    super.viewDidLoad()
    let bundle = Bundle(for: PrivacyCover.self).url(forResource: "PrivacyCover", withExtension: "bundle").flatMap(Bundle.init)
    icon.image = UIImage(named: "Lock", in: bundle, with: nil)
    icon.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(icon)
    NSLayoutConstraint.activate([
      icon.widthAnchor.constraint(equalToConstant: 56),
      icon.heightAnchor.constraint(equalToConstant: 56),
      icon.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      // Where `AppLockScreen` draws its own.
      icon.topAnchor.constraint(equalTo: view.centerYAnchor, constant: -80),
    ])
  }

  func show(_ state: CoverState, lock: UIView?) {
    view.backgroundColor = state.background
    icon.tintColor = state.icon
    if let lock, lock.superview !== view {
      lock.frame = view.bounds
      lock.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      view.addSubview(lock)
      UIAccessibility.post(notification: .screenChanged, argument: lock)
    }
  }
}
