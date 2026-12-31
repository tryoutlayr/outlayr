package expo.modules.tiletransition

import android.content.Context
import android.graphics.Rect
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

class TileTransitionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TileTransition")

    View(TileView::class) {
      Prop("tile") { view, tile: String -> view.tile = tile }
      Prop("color") { view, color: Int -> view.color = color }
    }

    View(TilePageView::class) {
      Name("TilePage")
      Events("onClosed")

      Prop("tile") { view, tile: String -> view.tile = tile }
      Prop("focused") { view, focused: Boolean -> view.focused = focused }

      AsyncFunction("close") { view: TilePageView -> view.close() }
      AsyncFunction("expectPop") { view: TilePageView -> view.expectPop() }
    }
  }
}

/** Wraps a tile so the page that opens from it can find where it is now, wherever it scrolled or rotated to. */
class TileView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var color = 0

  var tile: String = ""
    set(value) {
      forget()
      field = value
      if (isAttachedToWindow) tiles[value] = WeakReference(this)
    }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    tiles[tile] = WeakReference(this)
  }

  override fun onDetachedFromWindow() {
    forget()
    super.onDetachedFromWindow()
  }

  private fun forget() {
    if (tiles[tile]?.get() === this) tiles.remove(tile)
  }

  companion object {
    private val tiles = mutableMapOf<String, WeakReference<TileView>>()

    /** Null when the tile is gone or mostly scrolled away: there is nothing to land on. */
    fun find(tile: String): TileView? {
      val view = tiles[tile]?.get() ?: return null
      val visible = Rect()
      if (!view.isShown || !view.getGlobalVisibleRect(visible)) return null
      return view.takeIf { visible.width() * visible.height() * 2 >= it.width * it.height }
    }
  }
}
