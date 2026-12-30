package com.tryoutlayr.wear

import java.io.Serializable
import kotlin.math.pow
import kotlin.math.roundToLong

data class Money(
  val symbol: String,
  val decimal: String,
  val group: String,
  val minorUnits: Int,
  val cents: Boolean,
) : Serializable {
  val scale = 10.0.pow(minorUnits).toLong()

  fun grouped(whole: String) = whole.reversed().chunked(3).asReversed()
    .joinToString(group) { it.reversed() }

  fun format(amount: Double): String {
    val units = (amount * scale).roundToLong()
    if (!cents) return symbol + grouped(((units + scale / 2) / scale).toString())
    val integer = symbol + grouped((units / scale).toString())
    return if (minorUnits == 0) integer else integer + decimal + (units % scale).toString().padStart(minorUnits, '0')
  }
}

data class AmountEntry(val whole: String = "", val fraction: String? = null) : Serializable {
  fun units(money: Money): Long =
    (whole.toLongOrNull() ?: 0) * money.scale +
      (fraction.orEmpty().padEnd(money.minorUnits, '0').toLongOrNull() ?: 0)

  fun digit(value: Int, money: Money): AmountEntry = when {
    fraction != null -> if (fraction.length < money.minorUnits) copy(fraction = fraction + value) else this
    whole == "0" -> copy(whole = value.toString())
    whole.length < 9 - money.minorUnits -> copy(whole = whole + value)
    else -> this
  }

  fun point(money: Money) = if (money.minorUnits > 0 && fraction == null) {
    AmountEntry(whole.ifEmpty { "0" }, "")
  } else this

  fun backspace() = when (fraction) {
    null -> copy(whole = whole.dropLast(1))
    "" -> copy(fraction = null)
    else -> copy(fraction = fraction.dropLast(1))
  }

  fun display(money: Money): Pair<String, String> {
    val decimal = if (money.minorUnits > 0) money.decimal else ""
    val typed = money.symbol + money.grouped(whole) + (fraction?.let { decimal + it } ?: "")
    val ghost = (if (whole.isEmpty()) "0" else "") + (if (fraction == null) decimal else "") +
      "0".repeat(money.minorUnits - fraction.orEmpty().length)
    return typed to ghost
  }
}
