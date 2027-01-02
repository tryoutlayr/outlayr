package expo.modules.privacycover

import android.animation.ValueAnimator
import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.RenderEffect
import android.graphics.Shader
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
import androidx.core.view.children
import androidx.core.view.WindowCompat
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

private const val REPLACED_MS = 200L
private const val LOOK_MS = 100L

// The unlock: the lock's text goes, Ori opens the padlock, and then the page comes through.
private const val LOCK_OUT_MS = 75L
private const val PADLOCK_MS = 130L
private const val MELT_MS = 230L
private const val LOCK_IN_MS = 200L
private const val SHARPEN_FROM = 40f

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

  /** Since the last time the app was in front, it left for real. */
  private var left = false
  private var activity: () -> Activity? = { null }
  private var onLeave: () -> Unit = {}
  private var window: CoverWindow? = null
  private var page: CoverView? = null
  private var picture: Bitmap? = null

  /** The one on its way out. The page under it is open already. */
  private var melting: CoverWindow? = null
  private var lock: PrivacyLockView? = null

  /** Sheets, alerts and menus, clear until the page opens: each is on screen a frame longer than the page otherwise. */
  private var hidden = emptyList<View>()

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
      if (settled != next.openFor) {
        window?.unlock()
      }
      settled = next.openFor
    }
    refresh()
  }

  internal fun lockAppeared(view: PrivacyLockView) {
    lock = view
    view.content.alpha = 0f
    refresh()
    window?.ori?.prepare()
    if (!away) {
      showLock()
    }
  }

  internal fun lockLeft(view: PrivacyLockView) {
    (view.content.parent as? ViewGroup)?.removeView(view.content)
    if (lock === view) {
      lock = null
      refresh()
    }
  }

  /** The phone said no, and the lock says why. */
  internal fun refuse() {
    window?.ori?.play(Ori.Move.NO)
  }

  /** Not as the app leaves: then there is only Ori. Nor once unlocked, until React takes the lock away. */
  private fun showLock() {
    val content = lock?.content ?: return
    if (content.alpha == 0f && settled != leave.get()) {
      content.animate().alpha(1f).setDuration(LOCK_IN_MS).start()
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
    // An alert asked for while the app was away opens now.
    window?.stayOnTop()
    if (Trips.overran()) {
      relock()
    } else {
      refresh()
    }
    showLock()
    if (left) {
      window?.ori?.play(Ori.Move.SQUEEZE)
    }
    left = false
  }

  /** Whether the person is in a window of Outlayr, and not in the phone's own unlock prompt. */
  internal fun hasFocus(): Boolean {
    val windows = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      WindowInspector.getGlobalWindowViews()
    } else {
      listOfNotNull(activity()?.window?.decorView, window?.window?.decorView)
    }
    return windows.any(View::hasWindowFocus)
  }

  /** From `MainActivity`: in the recent apps Outlayr is in full view behind the launcher, and not paused yet. */
  fun inFront(top: Boolean) {
    inFront = top
    refresh()
  }

  private fun relock() {
    left = true
    leave.incrementAndGet()
    lock?.content?.run {
      animate().cancel()
      alpha = 0f
    }
    window?.ori?.rest()
    refresh()
    // After React Native's own "background" or "active", or the lock asks for a finger while the app is leaving.
    main.post { onLeave() }
  }

  private fun refresh() {
    val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed } ?: return remove()
    // The system takes its picture for the recent apps whenever it likes, and may do it before the cover is drawn.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      activity.setRecentsScreenshotEnabled(!state.armed)
    }
    val locked = lock != null || (state.armed && settled != leave.get())
    // In split screen the person looks at both apps, so there only leaving counts.
    val gone = away || !(inFront || activity.isInMultiWindowMode)
    if (!locked && !(state.armed && gone)) {
      val moves = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && ValueAnimator.areAnimatorsEnabled()
      return if (state.armed && !away && moves) melt() else remove()
    }
    if (window?.activity !== activity) {
      remove()
      cover(activity)
    }
    page?.paint(state)
    window?.paint(state, lock?.content)
  }

  private fun cover(activity: Activity) {
    val page = CoverView(activity)
    // A lock that is there first hides a page nobody has seen yet.
    if (lock == null) {
      PageBlur.take(activity) {
        if (this.page === page) {
          picture = it
          page.dress(it)
          window?.dress(it)
        }
      }
    }
    (activity.window.decorView as ViewGroup).addView(page, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    this.page = page
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      hide(WindowInspector.getGlobalWindowViews().filter { it !== activity.window.decorView })
    }
    window = CoverWindow(activity).also { it.show() }
  }

  private fun hide(windows: List<View>) {
    windows.forEach { it.alpha = 0f }
    hidden += windows
  }

  private fun unhide() {
    hidden.forEach { it.alpha = 1f }
    hidden = emptyList()
  }

  /** Nobody sees a window that opens while the app is away, so the cover looks less often. */
  internal val watched get() = !away

  /**
   * Android puts the newest window of an app on top, so an alert that opens while the app is locked would cover it.
   * It has not drawn yet.
   */
  internal fun raise(covered: CoverWindow, above: List<View>) {
    if (window !== covered || covered.activity.isDestroyed) return
    hide(above)
    window = CoverWindow(covered.activity).also {
      it.show()
      it.dress(picture)
      it.paint(state, lock?.content)
    }
    // Once the new one has drawn, or what is behind would show in between.
    main.postDelayed(covered::dismiss, REPLACED_MS)
  }

  private fun melt() {
    val window = window ?: return
    this.window = null
    removePage()
    unhide()
    melting = window
    // By the clock: a stalled animation must not leave the page blurred.
    main.postDelayed({
      window.stop()
      if (melting === window) melting = null
    }, window.melt())
  }

  /** Without a word: the app is going away, or there is nothing to unlock any more. */
  internal fun remove() {
    melting?.stop()
    melting = null
    removePage()
    unhide()
    window?.dismiss()
    window = null
  }

  private fun removePage() {
    page?.let { (it.parent as? ViewGroup)?.removeView(it) }
    page = null
    picture = null
  }
}

internal class CoverWindow(val activity: Activity) : Dialog(activity, android.R.style.Theme_Translucent_NoTitleBar) {
  private val cover = CoverView(activity)
  private val look = Runnable(::stayOnTop)
  private var unlockedAt = 0L
  private var sharpen: ValueAnimator? = null
  val ori get() = cover.ori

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
    stayOnTop()
  }

  /**
   * Nothing tells when another window of the app opens, so this looks, and does it before each frame draws. Not before
   * Android 10: the fingerprint prompt may be a window of the app there, and must stay in front.
   */
  fun stayOnTop() {
    val decor = window?.decorView ?: return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !decor.isAttachedToWindow) return
    decor.removeCallbacks(look)
    val above = WindowInspector.getGlobalWindowViews().dropWhile { it !== decor }.drop(1)
    when {
      above.isNotEmpty() -> PrivacyCover.raise(this, above)
      PrivacyCover.watched -> decor.postOnAnimation(look)
      else -> decor.postDelayed(look, LOOK_MS)
    }
  }

  fun dress(picture: Bitmap?) = cover.dress(picture)

  fun unlock() {
    unlockedAt = SystemClock.uptimeMillis()
    cover.hideLock()
    ori.play(Ori.Move.UNLOCK)
  }

  /** Ori opens the padlock first. The page takes touches from the start. Answers how long it takes. */
  fun melt(): Long {
    window?.apply {
      addFlags(LayoutParams.FLAG_NOT_TOUCHABLE or LayoutParams.FLAG_NOT_FOCUSABLE)
      setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    }
    val delay = max(0, unlockedAt + PADLOCK_MS - SystemClock.uptimeMillis())
    cover.animate().alpha(0f).setStartDelay(delay).setDuration(MELT_MS).start()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      sharpen(activity.window.decorView, delay)
    }
    return delay + MELT_MS
  }

  /** The page comes into focus under the cover as that fades. */
  @RequiresApi(Build.VERSION_CODES.S)
  private fun sharpen(page: View, delay: Long) {
    sharpen = ValueAnimator.ofFloat(SHARPEN_FROM, 0f).apply {
      startDelay = delay
      duration = MELT_MS
      addUpdateListener {
        val radius = it.animatedValue as Float
        page.setRenderEffect(if (radius < 1) null else RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP))
      }
      start()
    }
  }

  fun stop() {
    if (!isShowing) return
    sharpen?.cancel()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      activity.window.decorView.setRenderEffect(null)
    }
    dismiss()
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
  private val picture = ImageView(activity).apply { scaleType = ImageView.ScaleType.FIT_XY }

  /** Keeps the lock's text readable, whatever page is behind. */
  private val veil = View(activity)
  val ori = Ori(activity)

  init {
    addView(picture, LayoutParams(MATCH_PARENT, MATCH_PARENT))
    addView(veil, LayoutParams(MATCH_PARENT, MATCH_PARENT))
    // `AppLockScreen` puts its text below this.
    val side = (Ori.SIDE * resources.displayMetrics.density).toInt()
    addView(ori, LayoutParams(side, side, Gravity.CENTER))
  }

  fun paint(state: CoverState) {
    val background = state.background.toColorInt()
    setBackgroundColor(background)
    veil.setBackgroundColor(background)
    veil.alpha = if (state.dark) 0.68f else 0.56f
    ori.paint(state.dark)
  }

  fun dress(page: Bitmap?) = picture.setImageBitmap(page)

  fun hideLock() {
    children.filterIsInstance<LockRoot>().forEach { it.animate().alpha(0f).setDuration(LOCK_OUT_MS).start() }
  }
}
