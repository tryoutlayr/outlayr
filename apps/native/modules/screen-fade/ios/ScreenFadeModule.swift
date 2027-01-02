import ExpoModulesCore
import UIKit

/// Long enough for the slowest phone to draw the new theme: only a JS runtime that died gets here.
private let forgottenAfter: TimeInterval = 5

public class ScreenFadeModule: Module {
  private var cover: UIView?
  private var fade: UIViewPropertyAnimator?
  private var resigning: NSObjectProtocol?
  private weak var lock: UIView?

  public func definition() -> ModuleDefinition {
    Name("ScreenFade")

    AsyncFunction("hold") { () -> Bool in
      self.hold()
    }
    .runOnQueue(.main)

    AsyncFunction("release") {
      self.release()
    }
    .runOnQueue(.main)

    View(ScreenFadeLockView.self) {}

    OnCreate {
      // Before the app switcher takes its card.
      self.resigning = NotificationCenter.default.addObserver(
        forName: UIApplication.willResignActiveNotification, object: nil, queue: .main
      ) { [weak self] _ in
        self?.drop()
      }
    }

    OnDestroy {
      if let resigning = self.resigning {
        NotificationCenter.default.removeObserver(resigning)
      }
      DispatchQueue.main.async {
        self.drop()
      }
    }
  }

  /// Runs as the app lock enters the window, so no frame can show the lock under a picture of what it hides.
  func lockAppeared(_ view: UIView) {
    lock = view
    drop()
  }

  private func hold() -> Bool {
    // The picture is taken with any earlier cover still up, so a tap mid-fade goes on from what is on screen.
    guard lock?.window == nil,
      !UIAccessibility.isReduceMotionEnabled,
      let window = activeWindow(),
      let picture = window.snapshotView(afterScreenUpdates: false)
    else {
      drop()
      return false
    }
    picture.isUserInteractionEnabled = false
    picture.accessibilityElementsHidden = true
    picture.frame = window.bounds
    window.addSubview(picture)
    drop()
    cover = picture

    DispatchQueue.main.asyncAfter(deadline: .now() + forgottenAfter) { [weak self, weak picture] in
      guard let self, let picture, self.cover === picture, self.fade == nil else { return }
      self.release()
    }
    return true
  }

  private func release() {
    guard let picture = cover, fade == nil else { return }
    // `EASE_DISSOLVE` in theme/motion.ts.
    let animator = UIViewPropertyAnimator(
      duration: 0.3,
      controlPoint1: CGPoint(x: 0.2, y: 0),
      controlPoint2: CGPoint(x: 0, y: 1)
    ) {
      picture.alpha = 0
    }
    animator.addCompletion { [weak self] _ in
      self?.drop()
    }
    fade = animator
    animator.startAnimation()
  }

  private func drop() {
    fade?.stopAnimation(true)
    fade = nil
    cover?.removeFromSuperview()
    cover = nil
  }

  private func activeWindow() -> UIWindow? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive }?
      .keyWindow
  }
}

/// Drawn by the app lock, with nothing in it: its arrival takes the picture away.
public final class ScreenFadeLockView: ExpoView {
  public override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return }
    let module = appContext?.moduleRegistry.get(moduleWithName: "ScreenFade") as? ScreenFadeModule
    module?.lockAppeared(self)
  }
}
