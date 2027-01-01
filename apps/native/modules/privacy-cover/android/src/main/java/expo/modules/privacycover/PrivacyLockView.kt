package expo.modules.privacycover

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.config.ReactFeatureFlags
import com.facebook.react.uimanager.JSPointerDispatcher
import com.facebook.react.uimanager.JSTouchDispatcher
import com.facebook.react.uimanager.RootView
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Where the app lock is in React. What it draws goes to the window of [PrivacyCover], for as long as it is mounted. */
class PrivacyLockView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  internal val content = LockRoot(context as ThemedReactContext)

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    PrivacyCover.lockAppeared(this)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    PrivacyCover.lockLeft(this)
  }
}

/** Sends touches to React Native, like the root of a `Modal`: no root view of React's is above it. */
@SuppressLint("ViewConstructor")
internal class LockRoot(private val reactContext: ThemedReactContext) : FrameLayout(reactContext), RootView {
  private val touches = JSTouchDispatcher(this)
  private val pointers = if (ReactFeatureFlags.dispatchPointerEvents) JSPointerDispatcher(this) else null
  private val events
    get() = UIManagerHelper.getEventDispatcher(reactContext)

  // Yoga has placed the children already.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    events?.let {
      touches.handleTouchEvent(event, it, reactContext)
      pointers?.handleMotionEvent(event, it, true)
    }
    return super.onInterceptTouchEvent(event)
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    events?.let {
      touches.handleTouchEvent(event, it, reactContext)
      pointers?.handleMotionEvent(event, it, false)
    }
    super.onTouchEvent(event)
    // Or the rest of a gesture that starts on nothing never comes.
    return true
  }

  @OptIn(UnstableReactNativeAPI::class)
  override fun onChildStartedNativeGesture(childView: View?, ev: MotionEvent) {
    events?.let {
      touches.onChildStartedNativeGesture(ev, it, reactContext)
      pointers?.onChildStartedNativeGesture(childView, ev, it)
    }
  }

  override fun onChildEndedNativeGesture(childView: View, ev: MotionEvent) {
    events?.let { touches.onChildEndedNativeGesture(ev, it) }
    pointers?.onChildEndedNativeGesture()
  }

  override fun handleException(t: Throwable) {
    reactContext.reactApplicationContext.handleException(RuntimeException(t))
  }
}
