package expo.modules.privacycover

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.os.Build
import android.view.View
import android.widget.ImageView
import java.util.concurrent.Executors

/** Ori hugging the padlock. She starts as a still, so the cover never waits for a picture, and moves once at a time. */
@SuppressLint("ViewConstructor", "AppCompatCustomView")
internal class Ori(context: Context) : ImageView(context) {
  enum class Move(val file: String) { SQUEEZE("squeeze"), NO("no"), UNLOCK("unlock") }

  private var dark: Boolean? = null
  private var moves: Map<Move, AnimatedImageDrawable> = emptyMap()
  private var loading = false

  /** Asked for before its picture was there. */
  private var waiting: Move? = null

  init {
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun paint(dark: Boolean) {
    if (dark == this.dark) return
    this.dark = dark
    rest()
  }

  fun prepare() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || loading || moves.isNotEmpty()) return
    val dark = dark ?: return
    loading = true
    val assets = context.assets
    worker.execute {
      val loaded = Move.entries.mapNotNull { move ->
        val picture = ImageDecoder.decodeDrawable(ImageDecoder.createSource(assets, file(move.file, dark)))
        (picture as? AnimatedImageDrawable)?.let { move to it.apply { repeatCount = 0 } }
      }.toMap()
      post {
        loading = false
        if (dark != this.dark) return@post prepare()
        moves = loaded
        waiting?.let(::play)
      }
    }
  }

  fun play(move: Move) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !ValueAnimator.areAnimatorsEnabled()) return
    val picture = moves[move]
    if (picture == null) {
      waiting = move
      return prepare()
    }
    waiting = null
    setImageDrawable(picture)
    picture.start()
  }

  /** Back to the still. */
  fun rest() {
    moves = emptyMap()
    waiting = null
    setImageBitmap(still(context, dark ?: return))
  }

  companion object {
    const val SIDE = 150

    private val worker = Executors.newSingleThreadExecutor()
    private val stills = mutableMapOf<Boolean, Bitmap>()

    private fun file(name: String, dark: Boolean) = "ori-$name${if (dark) "-dark" else ""}.webp"

    /** Off the main thread, long before the first cover. */
    fun preload(context: Context) = worker.execute {
      still(context, true)
      still(context, false)
    }

    private fun still(context: Context, dark: Boolean): Bitmap = synchronized(stills) {
      stills.getOrPut(dark) { context.assets.open(file("still", dark)).use(BitmapFactory::decodeStream) }
    }
  }
}
