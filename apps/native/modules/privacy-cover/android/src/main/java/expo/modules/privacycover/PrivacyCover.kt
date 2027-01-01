package expo.modules.privacycover

import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.graphics.PorterDuff
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager.LayoutParams
import android.view.inspector.WindowInspector
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.annotation.RequiresApi
import androidx.core.graphics.toColorInt
import androidx.core.view.WindowCompat
import java.util.concurrent.atomic.AtomicInteger

private const val REPLACED_MS = 200L
private const val LOOK_MS = 100L

/**
 * Covers the app from the moment it leaves until the app lock has answered, in two places. A view in the page's own
 * window is drawn in the same frame as the page. A window above it also covers sheets, dialogs and menus, which have
 * windows of their own, and holds the app lock on top of the cover.
 *
 * It decides on its own when to go up, because JavaScript may be frozen as the app leaves. It outlives a JavaScript
 * reload for the same reason. Main thread only, except [leave].
 */
object PrivacyCover {
  /**
   * Counts the times the app went away. The page is open for one of them, so an unlock that arrives after the next one
   * opens nothing. Written on the main thread, read by JavaScript.
   */
  internal val leave = AtomicInteger(1)

  private val main = Handler(Looper.getMainLooper())
  private var state = CoverState()
  private var settled = 0
  private var away = false
  private var inFront = true
  private var activity: () -> Activity? = { null }
  private var onLeave: () -> Unit = {}
  private var window: CoverWindow? = null
  private var page: CoverView? = null
  private var lock: PrivacyLockView? = null

  /**
   * A new JavaScript runtime starts locked. Until its lock is mounted there is no page to cover, and it may open on an
   * error screen that must stay in reach.
   */
  internal fun begin(activity: () -> Activity?, onLeave: () -> Unit) {
    this.activity = activity
    this.onLeave = onLeave
    state = CoverState()
    Trips.end()
    refresh()
  }

  internal fun update(next: CoverState) {
    state = next
    if (next.openFor == leave.get()) {
      settled = next.openFor
    }
    refresh()
  }

  internal fun lockAppeared(view: PrivacyLockView) {
    lock = view
    refresh()
  }

  internal fun lockLeft(view: PrivacyLockView) {
    (view.content.parent as? ViewGroup)?.removeView(view.content)
    if (lock === view) {
      lock = null
      refresh()
    }
  }

  internal fun left() {
    away = true
    if (Trips.leaves()) {
      refresh()
    } else {
      relock()
    }
  }

  internal fun returned() {
    away = false
    if (Trips.overran()) {
      relock()
    } else {
      refresh()
    }
  }

  /** From `MainActivity`: in the recent apps Outlayr is in full view behind the launcher, and not paused yet. */
  fun inFront(top: Boolean) {
    inFront = top
    refresh()
  }

  private fun relock() {
    leave.incrementAndGet()
    refresh()
    // After React Native's own "background" or "active", or the lock asks for a finger while the app is leaving.
    main.post { onLeave() }
  }

  private fun refresh() {
    val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed } ?: return takeDown()
    // The system takes its picture for the recent apps whenever it likes, and may do it before the cover is drawn.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      activity.setRecentsScreenshotEnabled(!state.armed)
    }
    val locked = lock != null || (state.armed && settled != leave.get())
    // In split screen the person looks at both apps, so there only leaving counts.
    val gone = away || !(inFront || activity.isInMultiWindowMode)
    if (!locked && !(state.armed && gone)) {
      return takeDown()
    }
    if (window?.activity !== activity) {
      takeDown()
      page = CoverView(activity).also {
        (activity.window.decorView as ViewGroup).addView(it, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
      }
      window = CoverWindow(activity).also { it.show() }
    }
    page?.paint(state)
    window?.paint(state, lock?.content)
  }

  /** Android puts the newest window of an app on top, so an alert that opens while the app is locked would cover it. */
  internal fun raise(covered: CoverWindow) {
    if (window !== covered || covered.activity.isDestroyed) return
    window = CoverWindow(covered.activity).also {
      it.show()
      it.paint(state, lock?.content)
    }
    // Once the new one has drawn, or what is behind would show in between.
    main.postDelayed(covered::dismiss, REPLACED_MS)
  }

  internal fun takeDown() {
    page?.let { (it.parent as? ViewGroup)?.removeView(it) }
    page = null
    window?.dismiss()
    window = null
  }
}

internal class CoverWindow(val activity: Activity) : Dialog(activity, android.R.style.Theme_Translucent_NoTitleBar) {
  private val cover = CoverView(activity)

  init {
    setContentView(cover, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    window?.apply {
      WindowCompat.setDecorFitsSystemWindows(this, false)
      setLayout(MATCH_PARENT, MATCH_PARENT)
      setWindowAnimations(0)
      // In front of the keyboard, which the page under the cover may have up.
      addFlags(LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS or LayoutParams.FLAG_ALT_FOCUSABLE_IM)
      // Android takes no picture of an app that has a secure window. Only the cover is one, so the person's own
      // screenshots of their ledger still work. From Android 13 on `setRecentsScreenshotEnabled` does this.
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        addFlags(LayoutParams.FLAG_SECURE)
      }
      @Suppress("DEPRECATION")
      statusBarColor = Color.TRANSPARENT
      @Suppress("DEPRECATION")
      navigationBarColor = Color.TRANSPARENT
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        isNavigationBarContrastEnforced = false
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        attributes.layoutInDisplayCutoutMode = when {
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
          else -> LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
      }
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      stayOnTop()
    }
  }

  /**
   * Nothing tells when another window of the app opens, so this looks. Not before Android 10: the fingerprint prompt may
   * be a window of the app there, and must stay in front.
   */
  @RequiresApi(Build.VERSION_CODES.Q)
  private fun stayOnTop() {
    val decor = window?.decorView ?: return
    if (!decor.isAttachedToWindow) return
    if (WindowInspector.getGlobalWindowViews().lastOrNull() === decor) {
      decor.postDelayed(::stayOnTop, LOOK_MS)
    } else {
      PrivacyCover.raise(this)
    }
  }

  // Back must not close the cover, nor move the page behind it.
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    activity.moveTaskToBack(true)
  }

  fun paint(state: CoverState, lock: LockRoot?) {
    cover.paint(state)
    window?.apply {
      setBackgroundDrawable(ColorDrawable(state.background.toColorInt()))
      WindowCompat.getInsetsController(this, decorView).apply {
        isAppearanceLightStatusBars = !state.dark
        isAppearanceLightNavigationBars = !state.dark
      }
    }
    if (lock != null && lock.parent !== cover) {
      (lock.parent as? ViewGroup)?.removeView(lock)
      cover.addView(lock, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }
  }
}

private class CoverView(activity: Activity) : FrameLayout(activity) {
  private val icon = ImageView(activity).apply { setImageResource(R.drawable.privacy_cover_lock) }

  init {
    addView(icon, LayoutParams(dp(56), dp(56), Gravity.CENTER))
    // `AppLockScreen` draws its own here: 80dp above the middle, to its top.
    icon.translationY = -dp(52).toFloat()
    icon.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun paint(state: CoverState) {
    setBackgroundColor(state.background.toColorInt())
    icon.setColorFilter(state.icon.toColorInt(), PorterDuff.Mode.SRC_IN)
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
