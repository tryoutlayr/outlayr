package expo.modules.privacycover

import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class CoverState : Record {
  /** The lock is on, and this phone can answer it. */
  @Field val armed: Boolean = false

  /** The leave the page was unlocked for. */
  @Field val openFor: Int? = null
  @Field val background: String = "#000000"
  @Field val dark: Boolean = true
}

class PrivacyCoverModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  /** At once in the activity's own callback. Expo repeats the ones that came while it was starting, on any thread. */
  private fun onMain(run: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) run() else main.post(run)
  }

  override fun definition() = ModuleDefinition {
    Name("PrivacyCover")

    Events("onLeave")

    OnCreate {
      val onLeave = { sendEvent("onLeave") }
      val activity = { appContext.currentActivity }
      PrivacyCover.leave.incrementAndGet()
      appContext.reactContext?.let(Ori::preload)
      main.post { PrivacyCover.begin(activity, onLeave) }
    }

    Function("leave") { PrivacyCover.leave.get() }

    Function("update") { state: CoverState ->
      main.post { PrivacyCover.update(state) }
      Unit
    }

    Function("refuse") {
      main.post(PrivacyCover::refuse)
      Unit
    }

    // False while the phone's own unlock prompt is up.
    AsyncFunction("hasFocus") { PrivacyCover.hasFocus() }.runOnQueue(Queues.MAIN)

    // Set at once, on JavaScript's thread: the activity that opens next pauses this one.
    Function("announceTrip") { Trips.announce() }

    Function("startTrip") { Trips.start() }

    Function("endTrip") { Trips.end() }

    OnActivityEntersForeground { onMain(PrivacyCover::returned) }

    OnActivityEntersBackground { onMain(PrivacyCover::left) }

    OnActivityDestroys { onMain(PrivacyCover::remove) }

    View(PrivacyLockView::class) {
      GroupView<PrivacyLockView> {
        AddChildView { parent, child: android.view.View, index -> parent.content.addView(child, index) }
        GetChildCount { parent -> parent.content.childCount }
        GetChildViewAt { parent, index -> parent.content.getChildAt(index) }
        RemoveChildViewAt { parent, index -> parent.content.removeViewAt(index) }
      }
    }
  }
}
