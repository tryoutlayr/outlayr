import ExpoModulesCore

struct CoverState: Record {
  /// The lock is on, and this phone can answer it.
  @Field var armed: Bool = false
  /// The leave the page was unlocked for.
  @Field var openFor: Int?
  @Field var background: UIColor = .systemBackground
  @Field var dark: Bool = false
}

public class PrivacyCoverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PrivacyCover")

    Events("onLeave")

    OnCreate {
      PrivacyCover.shared.begin { [weak self] in
        self?.sendEvent("onLeave")
      }
    }

    Function("leave") {
      PrivacyCover.shared.leave.load(ordering: .acquiring)
    }

    Function("update") { (state: CoverState) in
      DispatchQueue.main.async {
        PrivacyCover.shared.update(state)
      }
    }

    Function("refuse") {
      DispatchQueue.main.async {
        PrivacyCover.shared.refuse()
      }
    }

    View(PrivacyLockView.self) {}
  }
}
