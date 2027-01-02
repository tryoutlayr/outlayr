package expo.modules.tiletransition

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.graphics.drawable.Drawable
import android.os.Build
import androidx.annotation.RequiresApi

/** The tile drawn over its page at the page's full width, so scaled down to the tile's size it matches it exactly. */
class TileCover : Drawable() {
  private var color = 0
  private var colorAlpha = 0f
  private var pictureAlpha = 0f
  private var picture: Any? = null

  fun capture(tile: TileView?) {
    if (tile == null) return
    color = tile.color
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) picture = record(tile)
  }

  fun fade(color: Float, picture: Float) {
    colorAlpha = color
    pictureAlpha = picture
    invalidateSelf()
  }

  override fun draw(canvas: Canvas) {
    if (colorAlpha > 0f) {
      canvas.drawColor((color and 0xFFFFFF) or ((colorAlpha * 255).toInt() shl 24))
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && pictureAlpha > 0f && canvas.isHardwareAccelerated) {
      val node = picture as? RenderNode ?: return
      node.alpha = pictureAlpha
      val scale = bounds.width().toFloat() / node.width
      canvas.save()
      canvas.scale(scale, scale)
      canvas.drawRenderNode(node)
      canvas.restore()
    }
  }

  // Recorded, not drawn to a bitmap: a tile's images may be hardware bitmaps, which a software canvas refuses.
  @RequiresApi(Build.VERSION_CODES.Q)
  private fun record(tile: TileView): RenderNode = RenderNode("tile").apply {
    setPosition(0, 0, tile.width, tile.height)
    val canvas = beginRecording()
    try {
      tile.draw(canvas)
    } finally {
      endRecording()
    }
  }

  override fun setAlpha(alpha: Int) = Unit

  override fun setColorFilter(filter: ColorFilter?) = Unit

  @Deprecated("Required by Drawable")
  override fun getOpacity() = PixelFormat.TRANSLUCENT
}
