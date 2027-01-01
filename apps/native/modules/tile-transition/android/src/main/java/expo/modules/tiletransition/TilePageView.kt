package expo.modules.tiletransition

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.graphics.Outline
import android.graphics.RectF
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.view.RoundedCorner
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.doOnPreDraw
import com.swmansion.rnscreens.ScreenStack
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.roundToInt

private const val OPEN_MS = 440L
private const val CLOSE_MS = 360L
private const val RELEASE_MS = 260L
private const val CANCEL_MS = 200L
private const val POP_TIMEOUT_MS = 3000L

/** How much of the page's width a full back drag takes away. */
private const val DRAG_SHRINK = 0.14f
private const val SCRIM = 0.24f
private const val TILE_RADIUS_DP = 20f
private const val LIFT_DP = 8f

/** Material's emphasized curve. */
private val EASE = PathInterpolator(0.2f, 0f, 0f, 1f)

/**
 * Sits inside a page opened from a [TileView] and moves the whole native screen, app bar included, between the tile's
 * place and its own. The page is only ever scaled evenly and cropped, so its text never stretches.
 */
class TilePageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var tile = ""
  var focused = false
    set(value) {
      field = value
      updateBack()
    }

  private val onClosed by EventDispatcher()

  private var page: View? = null
  private var below: View? = null
  private var cover: TileCover? = null
  private var animator: ValueAnimator? = null
  private var pose = Pose()
  private var arrived = false
  private var closing = false
  private var dragging = false

  private val back = object : OnBackPressedCallback(false) {
    override fun handleOnBackStarted(backEvent: BackEventCompat) {
      dragging = !closing && animator == null && canFly
      if (dragging) prepare()
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
      if (dragging && !closing) show(dragged(backEvent))
    }

    override fun handleOnBackCancelled() {
      if (dragging && !closing) restore()
    }

    override fun handleOnBackPressed() {
      // JavaScript decides what Back means here: an open search may take it, and only a pop comes back as `close`.
      isEnabled = false
      activity?.onBackPressedDispatcher?.onBackPressed()
      isEnabled = true
      if (dragging) postDelayed(restoreUnlessClosing, CANCEL_MS)
    }
  }

  private val restoreUnlessClosing = Runnable { if (!closing) restore() }

  /** Only a pop that never came leaves the page attached: bring it back instead of leaving the screen empty. */
  private val returnUnlessPopped = Runnable {
    closing = false
    settle()
  }

  /** Back can arrive before the page has a size, and a flight without one divides by zero. */
  private val canFly
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && ValueAnimator.areAnimatorsEnabled() &&
      page.let { it != null && it.width > 0 && it.height > 0 }

  private val activity get() = appContext.currentActivity as? ComponentActivity

  // A turn or a fold moves both ends of the flight, so it lands at once instead of heading for the old place.
  // The page's first layout, from nothing to its full size, is not one.
  private val resized = View.OnLayoutChangeListener { _, l, t, r, b, oldL, oldT, oldR, oldB ->
    if (oldR > oldL && (r - l != oldR - oldL || b - t != oldB - oldT)) post(land)
  }

  private val land = Runnable { animator?.end() ?: if (dragging) settle() else Unit }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    var view: View = this
    while (view.parent !is ScreenStack) view = view.parent as? View ?: return
    val stack = view.parent as ScreenStack
    page = view
    below = stack.getChildAt(stack.indexOfChild(view) - 1)
    view.addOnLayoutChangeListener(resized)
    activity?.onBackPressedDispatcher?.addCallback(back)
    updateBack()
    // The page is attached again after a page over it closes; it already arrived, so it must not fly in twice.
    if (arrived) settle() else view.doOnPreDraw { open() }
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(restoreUnlessClosing)
    removeCallbacks(returnUnlessPopped)
    removeCallbacks(land)
    animator?.cancel()
    // A page opened over this one cuts its close short; Back has to work again once that page is gone.
    closing = false
    // Only the next attach settles the page: a popped one loses its content first, so shown here it would leave its
    // app bar over the tiles for a moment.
    below?.foreground = null
    back.remove()
    page?.removeOnLayoutChangeListener(resized)
    page = null
    below = null
    super.onDetachedFromWindow()
  }

  private fun updateBack() {
    back.isEnabled = focused && page != null
  }

  private fun open() {
    arrived = true
    val start = tilePose()
    if (closing || start == null || !canFly) return
    prepare()
    cover?.capture(TileView.find(tile))
    show(start)
    fly(fullPose(), OPEN_MS, Fades.OPEN) { settle() }
  }

  fun close() {
    if (closing) return
    closing = true
    removeCallbacks(restoreUnlessClosing)
    if (!canFly) {
      onClosed(emptyMap<String, Any>())
      return
    }
    prepare()
    cover?.capture(TileView.find(tile))
    fly(tilePose() ?: awayPose(), if (dragging) RELEASE_MS else CLOSE_MS, Fades.CLOSE) {
      // The pop arrives from JavaScript a few frames later; until then the page must not sit over its tile.
      page?.visibility = INVISIBLE
      below?.foreground = null
      onClosed(emptyMap<String, Any>())
    }
  }

  /** Called once JavaScript has asked for the pop. Busy with a theme change, it can take seconds to get that far. */
  fun expectPop() {
    if (closing) postDelayed(returnUnlessPopped, POP_TIMEOUT_MS)
  }

  private fun restore() {
    fly(fullPose(), CANCEL_MS, Fades.OPEN) { settle() }
  }

  private fun fly(target: Pose, duration: Long, fades: Fades, done: () -> Unit) {
    animator?.cancel()
    val from = pose
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      this.duration = duration
      interpolator = null
      addUpdateListener { show(from.toward(target, it.animatedFraction, fades)) }
      addListener(object : AnimatorListenerAdapter() {
        private var cancelled = false
        override fun onAnimationCancel(animation: Animator) {
          cancelled = true
        }

        override fun onAnimationEnd(animation: Animator) {
          if (animator === animation) animator = null
          if (!cancelled) done()
        }
      })
      start()
    }
  }

  private fun prepare() {
    val page = page ?: return
    if (cover != null) return
    pose = fullPose()
    cover = TileCover().also { page.foreground = it }
    page.pivotX = 0f
    page.pivotY = 0f
    page.elevation = LIFT_DP * resources.displayMetrics.density
    page.outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        val scale = pose.rect.width() / view.width
        if (scale <= 0f) return
        val height = (pose.rect.height() / scale).roundToInt().coerceAtMost(view.height)
        outline.setRoundRect(0, 0, view.width, height, pose.radius / scale)
      }
    }
    page.clipToOutline = true
    below?.foreground = ColorDrawable(Color.BLACK)
  }

  private fun show(next: Pose) {
    val page = page ?: return
    pose = next
    val scale = next.rect.width() / page.width
    page.scaleX = scale
    page.scaleY = scale
    page.translationX = next.rect.left - page.left
    page.translationY = next.rect.top - page.top
    page.alpha = next.alpha
    page.invalidateOutline()
    cover?.fade(next.color, next.picture)
    below?.foreground?.alpha = (next.scrim * 255).roundToInt()
  }

  private fun settle() {
    dragging = false
    below?.foreground = null
    cover = null
    val page = page ?: return
    page.visibility = VISIBLE
    page.foreground = null
    page.clipToOutline = false
    page.outlineProvider = ViewOutlineProvider.BACKGROUND
    page.elevation = 0f
    page.scaleX = 1f
    page.scaleY = 1f
    page.translationX = 0f
    page.translationY = 0f
    page.alpha = 1f
  }

  private fun tilePose(): Pose? {
    val stack = page?.parent as? ViewGroup ?: return null
    val tile = TileView.find(tile) ?: return null
    val at = IntArray(2).also(tile::getLocationInWindow)
    val origin = IntArray(2).also(stack::getLocationInWindow)
    val left = (at[0] - origin[0]).toFloat()
    val top = (at[1] - origin[1]).toFloat()
    return Pose(
      rect = RectF(left, top, left + tile.width, top + tile.height),
      radius = TILE_RADIUS_DP * resources.displayMetrics.density,
      color = 1f,
      picture = 1f,
    )
  }

  private fun fullPose(): Pose {
    val page = page ?: return Pose()
    return Pose(
      rect = RectF(0f, 0f, page.width.toFloat(), page.height.toFloat()),
      radius = displayCorner(),
      scrim = SCRIM,
    )
  }

  /** With no tile to land on, the page shrinks a little and fades: the stack would drop it without any animation. */
  private fun awayPose(): Pose {
    val full = fullPose()
    val inset = full.rect.width() * DRAG_SHRINK / 2
    val rect = RectF(full.rect).apply { inset(inset, inset * height() / width()) }
    return full.copy(rect = rect, alpha = 0f, scrim = 0f)
  }

  /** The page stays against the edge the finger moves toward, and follows it by shrinking. */
  private fun dragged(event: BackEventCompat): Pose {
    val full = fullPose()
    val scale = 1f - DRAG_SHRINK * event.progress
    val width = full.rect.width() * scale
    val height = full.rect.height() * scale
    val left = if (event.swipeEdge == BackEventCompat.EDGE_LEFT) full.rect.width() - width else 0f
    val top = (full.rect.height() - height) / 2
    return full.copy(
      rect = RectF(left, top, left + width, top + height),
      radius = maxOf(full.radius, TILE_RADIUS_DP * resources.displayMetrics.density * event.progress),
    )
  }

  /** Matching the screen's own corners keeps the last frame of the flight identical to the page at rest. */
  private fun displayCorner(): Float =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) 0f
    else rootWindowInsets?.getRoundedCorner(RoundedCorner.POSITION_TOP_LEFT)?.radius?.toFloat() ?: 0f
}

/** When the tile's picture and its color come and go, as shares of the flight's time. */
private enum class Fades(val color: ClosedFloatingPointRange<Float>, val picture: ClosedFloatingPointRange<Float>) {
  OPEN(0.18f..0.62f, 0f..0.2f),
  CLOSE(0.1f..0.55f, 0.5f..0.9f),
}

private data class Pose(
  val rect: RectF = RectF(),
  val radius: Float = 0f,
  val color: Float = 0f,
  val picture: Float = 0f,
  val alpha: Float = 1f,
  val scrim: Float = 0f,
) {
  fun toward(to: Pose, time: Float, fades: Fades): Pose {
    val moved = EASE.getInterpolation(time)
    return Pose(
      rect = RectF(
        mix(rect.left, to.rect.left, moved),
        mix(rect.top, to.rect.top, moved),
        mix(rect.right, to.rect.right, moved),
        mix(rect.bottom, to.rect.bottom, moved),
      ),
      radius = mix(radius, to.radius, moved),
      color = mix(color, to.color, within(fades.color, time)),
      picture = mix(picture, to.picture, within(fades.picture, time)),
      alpha = mix(alpha, to.alpha, moved),
      scrim = mix(scrim, to.scrim, moved),
    )
  }
}

private fun mix(from: Float, to: Float, share: Float) = from + (to - from) * share

private fun within(range: ClosedFloatingPointRange<Float>, time: Float) =
  ((time - range.start) / (range.endInclusive - range.start)).coerceIn(0f, 1f)
