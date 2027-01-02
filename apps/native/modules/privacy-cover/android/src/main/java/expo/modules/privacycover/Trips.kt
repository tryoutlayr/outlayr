package expo.modules.privacycover

import android.os.SystemClock

private const val ANNOUNCED_MS = 5_000L

/**
 * Leaving a Custom Tab, the camera or a share sheet for Home sends no event of its own, so without a cap a detour from
 * the trip would leave the ledger open for good.
 */
private const val CAP_MS = 2 * 60 * 1_000L

/** The trips Outlayr makes itself. Android pauses the app for them exactly as it does for Home. */
internal object Trips {
  @Volatile private var announcedUntil = 0L
  @Volatile private var runningUntil = 0L
  private var leftAt: Long? = null

  /** The next leave, if it comes soon, is a trip. */
  fun announce() {
    announcedUntil = SystemClock.elapsedRealtime() + ANNOUNCED_MS
  }

  /** Every leave until [end] is a trip: a library pick leaves again for its crop screen. */
  fun start() {
    announce()
    runningUntil = SystemClock.elapsedRealtime() + CAP_MS
  }

  /** A trip that never left cannot excuse the next Home press. */
  fun end() {
    announcedUntil = 0
    runningUntil = 0
  }

  fun leaves(): Boolean {
    val now = SystemClock.elapsedRealtime()
    val trip = now <= announcedUntil || now <= runningUntil
    announcedUntil = 0
    leftAt = if (trip) now else null
    return trip
  }

  fun overran(): Boolean {
    val since = leftAt ?: return false
    leftAt = null
    return SystemClock.elapsedRealtime() - since > CAP_MS
  }
}
