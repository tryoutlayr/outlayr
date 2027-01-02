package expo.modules.privacycover

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.View
import android.view.WindowManager.LayoutParams
import android.view.inspector.WindowInspector
import androidx.annotation.RequiresApi
import kotlin.math.max

/**
 * The page as a few soft colors. The system's own blurs are not for this: behind them the length of an amount and the
 * height of a bar still show. Nor is more color: a balance in the red would.
 */
internal object PageBlur {
  /** Dp per pixel. The picture never holds more detail than this. */
  private const val STEP = 8f

  /** Pixels. Three boxes of this radius are as good as a gaussian of 76 dp. */
  private const val RADIUS = 9

  private val main = Handler(Looper.getMainLooper())

  /**
   * Ask before the cover is there: it is the last frame that is copied. [done] comes some frames later, or never, when
   * this Android cannot copy everything that is on screen. Then the cover stays plain.
   */
  fun take(activity: Activity, done: (Bitmap) -> Unit) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val decor = activity.window.decorView
    val scale = 1 / (activity.resources.displayMetrics.density * STEP)
    val page = Layer(decor, scale)
    val above = WindowInspector.getGlobalWindowViews().filter { it !== decor && it.isShown }.map { Layer(it, scale) }
    // Sheets, dialogs and menus have windows of their own, which can be copied since Android 14.
    if (above.isNotEmpty() && Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
    // All asked for at once: the cover clears the other windows in the next frame.
    var left = above.size + 1
    val copied = { result: Int ->
      if (result == PixelCopy.SUCCESS && --left == 0) {
        val canvas = Canvas(page.picture)
        above.forEach { it.draw(canvas) }
        soften(page.picture)
        done(page.picture)
      }
    }
    // Throws when a window has not drawn yet.
    runCatching {
      PixelCopy.request(activity.window, null, page.picture, copied, main)
      above.forEach { it.copy(copied) }
    }
  }

  /** One window, and where it was. */
  private class Layer(private val view: View, scale: Float) {
    val picture: Bitmap =
      Bitmap.createBitmap(size(view.width, scale), size(view.height, scale), Bitmap.Config.ARGB_8888)
    private val at = IntArray(2).also(view::getLocationOnScreen).map { it * scale }

    private fun size(pixels: Int, scale: Float) = max(1, (pixels * scale).toInt())

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    fun copy(copied: (Int) -> Unit) {
      val request = PixelCopy.Request.Builder.ofWindow(view).setDestinationBitmap(picture).build()
      PixelCopy.request(request, main::post) { copied(it.status) }
    }

    fun draw(canvas: Canvas) {
      val params = view.layoutParams as? LayoutParams
      if (params != null && params.flags and LayoutParams.FLAG_DIM_BEHIND != 0) {
        canvas.drawColor(Color.argb((params.dimAmount * 255).toInt(), 0, 0, 0))
      }
      canvas.drawBitmap(picture, at[0], at[1], null)
    }
  }

  private fun soften(picture: Bitmap) {
    val width = picture.width
    val height = picture.height
    val pixels = IntArray(width * height).also { picture.getPixels(it, 0, width, 0, 0, width, height) }
    val planes = listOf(16, 8, 0).map { shift ->
      IntArray(pixels.size) { pixels[it] shr shift and 255 }.also { plane ->
        repeat(3) {
          for (y in 0 until height) box(plane, y * width, 1, width)
          for (x in 0 until width) box(plane, x, width, height)
        }
      }
    }
    for (i in pixels.indices) {
      pixels[i] = Color.rgb(planes[0][i], planes[1][i], planes[2][i])
    }
    picture.setPixels(pixels, 0, width, 0, 0, width, height)
  }

  /** The mean of each pixel's neighbors in one row or column. Past an edge its last pixel goes on. */
  private fun box(plane: IntArray, from: Int, step: Int, count: Int) {
    val line = IntArray(count) { plane[from + it * step] }
    fun at(i: Int) = line[i.coerceIn(0, count - 1)]
    val size = 2 * RADIUS + 1
    var sum = (-RADIUS..RADIUS).sumOf(::at)
    for (i in 0 until count) {
      plane[from + i * step] = (sum + size / 2) / size
      sum += at(i + RADIUS + 1) - at(i - RADIUS)
    }
  }
}
