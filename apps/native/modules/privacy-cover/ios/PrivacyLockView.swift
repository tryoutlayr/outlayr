import ExpoModulesCore

/// Where the app lock is in React. What it draws goes to the window of `PrivacyCover`, for as long as it is mounted.
public final class PrivacyLockView: ExpoView {
  let content = UIView()

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    PrivacyLockTouches.attach(to: content)
  }

  public override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    content.insertSubview(childComponentView, at: index)
  }

  public override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      content.removeFromSuperview()
      PrivacyCover.shared.lockLeft(self)
    } else {
      PrivacyCover.shared.lockAppeared(self)
    }
  }
}
