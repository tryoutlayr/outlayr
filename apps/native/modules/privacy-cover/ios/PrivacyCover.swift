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
  /// Since the last time the app was in front, it left for real.
  private var left = false
  private var onLeave: () -> Void = {}
  private var window: CoverWindow?
  /// The one on its way out. The page under it is open already.
  private weak var melting: CoverWindow?
  private weak var lock: PrivacyLockView?
  private var typing = false

  private override init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(resigned), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(wentAway), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(comesBack), name: UIApplication.willEnterForegroundNotification, object: nil)
    center.addObserver(self, selector: #selector(returned), name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardCame), name: UIResponder.keyboardWillShowNotification, object: nil)
    center.addObserver(self, selector: #selector(keyboardWent), name: UIResponder.keyboardWillHideNotification, object: nil)
  }

  /// A new JavaScript runtime starts locked. Until its lock is mounted there is no page to cover, and it may open on an
  /// error screen that must stay in reach.
  func begin(onLeave: @escaping () -> Void) {
    Ori.preload()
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
      if settled != openFor {
        window?.unlock()
      }
      settled = openFor
    }
    refresh()
  }

  func lockAppeared(_ view: PrivacyLockView) {
    lock = view
    view.content.alpha = 0
    refresh()
    if !away {
      window?.ori.prepare()
      showLock()
    }
  }

  func lockLeft(_ view: PrivacyLockView) {
    guard lock === view else { return }
    lock = nil
    refresh()
  }

  /// The phone said no, and the lock says why.
  func refuse() {
    window?.ori.play(.no)
  }

  /// Not as the app leaves: then there is only Ori. Nor once unlocked, in the moment before React takes the lock away.
  private func showLock() {
    guard let content = lock?.content, content.alpha == 0, settled != leave.load(ordering: .acquiring) else { return }
    UIView.animate(withDuration: 0.2, delay: 0, options: .allowUserInteraction) { content.alpha = 1 }
    UIAccessibility.post(notification: .screenChanged, argument: content)
  }

  // Before the app switcher takes its picture. Face ID, Control Center and Apple Pay come through here too, and end in
  // `returned` without a `wentAway` in between, so they never ask for an unlock.
  @objc private func resigned() {
    away = true
    refresh()
  }

  @objc private func wentAway() {
    left = true
    leave.add(1, ordering: .acquiringAndReleasing)
    lock?.content.layer.removeAllAnimations()
    lock?.content.alpha = 0
    window?.ori.rest()
    refresh()
    onLeave()
  }

  @objc private func comesBack() {
    window?.ori.prepare()
  }

  @objc private func returned() {
    away = false
    refresh()
    showLock()
    if left {
      window?.ori.play(.squeeze)
    }
    left = false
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
        if state.armed {
          window.melt()
          melting = window
        } else {
          window.isHidden = true
        }
        self.window = nil
      }
      silence(scene, false)
      return
    }
    if window?.windowScene !== scene {
      melting?.isHidden = true
      // A lock that is there first hides a page nobody has seen yet.
      let solid = lock != nil || UIAccessibility.isReduceTransparencyEnabled
      window = CoverWindow(windowScene: scene, picture: solid ? nil : PageBlur.take(scene))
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
  private let cover: CoverController
  private weak var page: UIWindow?
  private var wasTyping = false
  private var unlockedAt: CFTimeInterval?

  var ori: Ori { cover.ori }

  init(windowScene: UIWindowScene, picture: UIImage?) {
    cover = CoverController(picture: picture)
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

  /// Face ID's own picture may still be up, and then the page opens a moment later.
  func unlock() {
    unlockedAt = CACurrentMediaTime()
    cover.hideLock()
    ori.play(.unlock)
  }

  /// Ori opens the padlock first. The page takes touches from the start, so nothing waits for this.
  func melt() {
    guard !UIAccessibility.isReduceMotionEnabled, windowScene?.activationState == .foregroundActive else {
      isHidden = true
      return
    }
    isUserInteractionEnabled = false
    let delay = unlockedAt.map { max(0, $0 + 0.13 - CACurrentMediaTime()) } ?? 0
    cover.melt(after: delay) { self.isHidden = true }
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
  let ori = Ori()
  /// Everything but the lock. Solid by itself, for when there is no picture.
  private let ground = UIView()
  private let picture: UIImageView
  /// Keeps the lock's text readable, whatever page is behind.
  private let veil = UIView()
  private weak var lock: UIView?

  init(picture: UIImage?) {
    self.picture = UIImageView(image: picture)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    fill(view, with: ground)
    fill(ground, with: picture)
    fill(ground, with: veil)
    ori.frame.size = CGSize(width: Ori.side, height: Ori.side)
    // `AppLockScreen` puts its text below this.
    ori.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
    ori.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]
    ground.addSubview(ori)
  }

  private func fill(_ parent: UIView, with child: UIView) {
    child.frame = parent.bounds
    child.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    parent.addSubview(child)
  }

  func show(_ state: CoverState, lock: UIView?) {
    loadViewIfNeeded()
    ground.backgroundColor = state.background
    veil.backgroundColor = state.background.withAlphaComponent(state.dark ? 0.68 : 0.56)
    ori.paint(dark: state.dark)
    if UIAccessibility.isReduceTransparencyEnabled {
      picture.image = nil
    }
    if let lock, lock.superview !== view {
      fill(view, with: lock)
      self.lock = lock
    }
  }

  func hideLock() {
    guard let lock else { return }
    UIView.animate(withDuration: 0.075) { lock.alpha = 0 }
  }

  func melt(after delay: TimeInterval, done: @escaping () -> Void) {
    // The page comes into focus under the cover as that fades.
    let soft = UIVisualEffectView(effect: UIBlurEffect(style: .regular))
    soft.frame = view.bounds
    view.insertSubview(soft, at: 0)
    let animator = UIViewPropertyAnimator(duration: 0.23, curve: .easeOut) { [ground] in
      soft.effect = nil
      ground.alpha = 0
    }
    animator.addCompletion { _ in done() }
    animator.startAnimation(afterDelay: delay)
  }
}
