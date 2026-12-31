package expo.modules.screenfade

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.ImageView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

private const val FADE_MS = 300L

/** A capture slower than this gives up its picture: the tap answers at once, or under the cover already up. */
private const val CAPTURE_MS = 120L

/** Long enough for the slowest phone to draw the new theme: only a JS runtime that died gets here. */
private const val FORGOTTEN_MS = 5000L

class ScreenFadeModule : Module() {
  private class Cover(val root: ViewGroup, val picture: ImageView, val forgotten: Runnable) {
    var fade: Animator? = null
  }

  private val main = Handler(Looper.getMainLooper())
  private var cover: Cover? = null
  private var inFront = true
  private var lock = WeakReference<View>(null)
  private var holds = 0

  /** Set while a copy is under way: gives it up, so it can never land after the app left the screen. */
  private var abandonCapture: (() -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("ScreenFade")

    AsyncFunction("hold") { promise: Promise ->
      hold(promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("release") { promise: Promise ->
      release(promise)
    }.runOnQueue(Queues.MAIN)

    View(ScreenFadeLockView::class) {}

    OnActivityEntersForeground {
      inFront = true
    }

    OnActivityEntersBackground {
      inFront = false
      abandon()
    }

    OnDestroy {
      main.post { drop() }
    }
  }

  /** Runs as the app lock enters the window, so no frame can show the lock under a picture of what it hides. */
  internal fun lockAppeared(view: View) {
    lock = WeakReference(view)
    abandon()
  }

  private fun abandon() {
    drop()
    abandonCapture?.invoke()
  }

  private fun hold(promise: Promise) {
    holds += 1
    abandonCapture?.invoke()
    // Copying a window came with Android 8.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    val window = appContext.currentActivity?.window
    val root = window?.peekDecorView() as? ViewGroup
    val locked = lock.get()?.isAttachedToWindow == true
    if (root == null || !root.isLaidOut || !inFront || locked || reducesMotion(root.context)) {
      drop()
      promise.resolve(false)
      return
    }
    val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
    // Held still until the copy is back, or the new picture would show an earlier moment of this fade.
    cover?.fade?.pause()
    var answered = false
    val answer = { copied: Boolean ->
      if (!answered) {
        answered = true
        abandonCapture = null
        // The picture was taken with any earlier cover still up, so a tap mid-fade goes on from what is on screen.
        // Without a picture the earlier cover stays: dropping it would cut to the theme the fade had not reached.
        if (copied || !root.isAttachedToWindow) {
          drop()
        }
        if (copied && root.isAttachedToWindow) {
          show(root, bitmap)
        }
        cover?.let(::watch)
        promise.resolve(cover != null)
      }
    }
    abandonCapture = { answer(false) }
    main.postDelayed({ answer(false) }, CAPTURE_MS)
    try {
      PixelCopy.request(window, bitmap, { result -> answer(result == PixelCopy.SUCCESS) }, main)
    } catch (_: IllegalArgumentException) {
      // The window lost its surface between the check and the copy.
      answer(false)
    }
  }

  /** The setting Reanimated's `ReduceMotion.System` reads. */
  private fun reducesMotion(context: Context) =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.TRANSITION_ANIMATION_SCALE, 1f) == 0f

  private fun show(root: ViewGroup, bitmap: Bitmap) {
    val picture = ImageView(root.context).apply {
      setImageBitmap(bitmap)
      scaleType = ImageView.ScaleType.FIT_XY
      measure(
        View.MeasureSpec.makeMeasureSpec(root.width, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(root.height, View.MeasureSpec.EXACTLY)
      )
      layout(0, 0, root.width, root.height)
    }
    // The overlay draws above every child and takes no touches or accessibility focus.
    root.overlay.add(picture)
    cover = Cover(root, picture, forgotten = { cover?.let(::fade) })
  }

  private fun watch(shown: Cover) {
    main.removeCallbacks(shown.forgotten)
    main.postDelayed(shown.forgotten, FORGOTTEN_MS)
  }

  /** Resolves once the fade has started, or once there is nothing left to fade. */
  private fun release(promise: Promise) {
    val shown = cover
    if (shown == null || !shown.root.isAttachedToWindow) {
      promise.resolve()
      return
    }
    // A later hold may keep this same cover for its own change, and must not have it fade under this release.
    val turn = holds
    // Compose draws the new colors up to two frames after its props change.
    shown.root.postOnAnimation {
      // A window replaced meanwhile never runs what is posted to it.
      if (!shown.root.isAttachedToWindow) {
        promise.resolve()
        return@postOnAnimation
      }
      shown.root.postOnAnimation {
        if (cover === shown && turn == holds) {
          fade(shown)
        }
        promise.resolve()
      }
    }
  }

  private fun fade(shown: Cover) {
    // A copy under way must not see this cover move, and replaces it when done.
    if (abandonCapture != null) {
      return
    }
    shown.fade?.let {
      it.resume()
      return
    }
    shown.fade = ObjectAnimator.ofFloat(shown.picture, View.ALPHA, 0f).apply {
      duration = FADE_MS
      // `EASE_DISSOLVE` in theme/motion.ts.
      interpolator = PathInterpolator(0.2f, 0f, 0f, 1f)
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) {
          if (cover === shown) {
            drop()
          }
        }
      })
      start()
    }
  }

  private fun drop() {
    val shown = cover ?: return
    cover = null
    main.removeCallbacks(shown.forgotten)
    shown.fade?.cancel()
    shown.root.overlay.remove(shown.picture)
  }
}

/** Drawn by the app lock, with nothing in it: its arrival takes the picture away. */
class ScreenFadeLockView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    appContext.registry.getModule<ScreenFadeModule>()?.lockAppeared(this)
  }
}
