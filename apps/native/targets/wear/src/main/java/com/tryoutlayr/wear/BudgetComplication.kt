package com.tryoutlayr.wear

import android.app.PendingIntent
import android.content.Intent
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationRequest

class BudgetComplication : ComplicationDataSourceService() {
  override fun onComplicationRequest(request: ComplicationRequest, listener: ComplicationRequestListener) {
    val (snapshot, pending) = PhoneLink.get(this).ledger.value
    val now = System.currentTimeMillis()
    val budget = snapshot?.takeIf { it.current(now) }?.budget
    val today = snapshot?.today(now, pending)
    val value = budget?.getString("remaining") ?: today?.spent ?: "Outlayr"
    // Short text holds about seven characters: a budget shows its percent, a long total drops its cents.
    val short = budget?.getString("percent")
      ?: snapshot?.takeIf { value.length > 7 }?.let { value.substringBefore(it.money.decimal) }
      ?: value
    val fraction = budget?.getDouble("spentFraction")?.toFloat() ?: 0f
    listener.onComplicationData(data(request.complicationType, value, short, fraction))
  }

  override fun getPreviewData(type: ComplicationType) = data(type, "$42", "60%", 0.6f)

  private fun data(type: ComplicationType, value: String, short: String, fraction: Float): ComplicationData {
    val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    val text = PlainComplicationText.Builder(value).build()
    return if (type == ComplicationType.RANGED_VALUE) {
      RangedValueComplicationData.Builder(fraction.coerceIn(0f, 1f), 0f, 1f, text)
        .setText(text).setTapAction(open).build()
    } else {
      ShortTextComplicationData.Builder(PlainComplicationText.Builder(short).build(), text).setTapAction(open).build()
    }
  }
}
