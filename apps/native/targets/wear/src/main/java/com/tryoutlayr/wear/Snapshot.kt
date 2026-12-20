package com.tryoutlayr.wear

import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
private fun JSONObject.string(key: String) = if (isNull(key)) "" else getString(key)

data class Category(val id: String, val name: String, val color: String, val emoji: String, val income: Boolean)
data class Day(val label: String, val value: Double)
data class Entry(
  val at: Long,
  val day: String,
  val categoryId: String,
  val title: String,
  val amount: String,
  val color: String,
  val emoji: String,
  val income: Boolean,
)

class Write(val json: JSONObject) {
  val id = json.getString("id")
  val amount = json.getDouble("amount")
  val income = json.getBoolean("income")
  val categoryId = json.getString("categoryId")
  val date = json.getLong("date")

  constructor(category: Category, amount: Double) : this(
    JSONObject()
      .put("id", UUID.randomUUID().toString())
      .put("amount", amount)
      .put("income", category.income)
      .put("note", "")
      .put("category", category.name)
      .put("categoryId", category.id)
      .put("date", System.currentTimeMillis())
  )

  fun entry(snapshot: Snapshot): Entry {
    val category = snapshot.categories.find { it.id == categoryId }
    return Entry(date, "", categoryId, json.getString("category"), snapshot.money.format(amount),
      category?.color.orEmpty(), category?.emoji.orEmpty(), income)
  }
}

class Snapshot(raw: String) {
  private val data = JSONObject(raw)
  val publishedAt = data.getLong("publishedAt")
  val zone: ZoneId = data.string("timeZone").takeIf { it.isNotEmpty() }?.let(ZoneId::of) ?: ZoneId.systemDefault()
  val money = data.getJSONObject("money").run {
    Money(getString("symbol"), getString("decimal"), getString("group"), getInt("minorUnits"), optBoolean("cents", true))
  }
  val todayLabel = data.getString("todayLabel")
  val labels = data.getJSONObject("labels")
  val budget = data.getJSONObject("budget")
  val endsAt = budget.optLong("endsAt", Long.MAX_VALUE)
  val week = data.getJSONObject("week").getJSONArray("days").objects().map {
    Day(it.getString("label"), it.getDouble("value"))
  }
  val average = data.getJSONObject("week").getString("average")
  val categories = data.getJSONArray("categories").objects().map {
    Category(it.getString("id"), it.getString("name"), it.string("color"), it.string("emoji"), it.getBoolean("income"))
  }
  private val rows = data.getJSONArray("entries").objects()
  val entries = rows.map {
    Entry(it.getLong("at"), it.string("date").ifEmpty { it.string("day") }, it.string("rootCategoryId"),
      it.string("note").ifEmpty { it.string("category") }, it.getString("amount"), it.string("color"),
      it.string("emoji"), it.getBoolean("income"))
  }
  val since = data.getJSONObject("applied").optLong("since", 0)
  val applied = buildSet {
    val ids = data.getJSONObject("applied").getJSONArray("ids")
    for (index in 0 until ids.length()) add(ids.getString(index))
    for (row in rows) if (!row.isNull("writeId")) add(row.getString("writeId"))
  }

  fun day(at: Long) = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
  fun current(now: Long) = budget.getBoolean("present") && now < endsAt

  fun elapsed(now: Long): Float {
    val initial = budget.getDouble("elapsedFraction")
    if (endsAt <= publishedAt) return initial.toFloat()
    return (initial + (1 - initial) * (now - publishedAt) / (endsAt - publishedAt)).toFloat().coerceIn(0f, 1f)
  }

  fun today(now: Long, pending: List<Write>): Today {
    val date = day(now)
    val fresh = date == day(publishedAt)
    val extra = pending.filter { !it.income && day(it.date) == date }.sumOf { it.amount }
    val days = week.mapIndexed { index, d ->
      Day(d.label, (if (fresh) d.value else 0.0) + if (index == week.lastIndex) extra else 0.0)
    }
    val spent = if (extra > 0) money.format(days.last().value)
      else data.getString(if (fresh) "todaySpent" else "zeroSpent")
    return Today(spent, if (fresh) days else emptyList())
  }
}

data class Today(val spent: String, val days: List<Day>)
