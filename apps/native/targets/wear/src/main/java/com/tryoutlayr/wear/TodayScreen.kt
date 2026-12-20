package com.tryoutlayr.wear

import android.text.format.DateFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Text
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date
import kotlinx.coroutines.delay

@Composable
fun clockTime(): Long {
  val time by produceState(System.currentTimeMillis()) {
    while (true) {
      value = System.currentTimeMillis()
      delay(60_000 - value % 60_000)
    }
  }
  return time
}

@Composable
fun Clock(now: Long, size: Dp) {
  Text(DateFormat.getTimeFormat(LocalContext.current).format(Date(now)),
    color = Grid.ink, fontSize = size.value.sp, lineHeight = (size.value * 1.15f).sp, fontWeight = FontWeight.Medium)
}

@Composable
fun TodayScreen(snapshot: Snapshot, pending: List<Write>, onLog: () -> Unit) {
  val now = clockTime()
  val today = snapshot.today(now, pending)
  val date = snapshot.day(now)
  val entries = pending.map { it.entry(snapshot) } + snapshot.entries
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val diameter = minOf(maxWidth, maxHeight)
    val unit = diameter / 240
    LazyColumn(
      modifier = Modifier.fillMaxSize(),
      horizontalAlignment = Alignment.CenterHorizontally,
      contentPadding = PaddingValues(bottom = diameter * 0.31f),
    ) {
      item {
        Box(Modifier.size(diameter), contentAlignment = Alignment.TopCenter) {
          if (snapshot.current(now)) {
            Orbit(snapshot, now)
            Column(Modifier.padding(top = unit * 37), horizontalAlignment = Alignment.CenterHorizontally) {
              Clock(now, unit * 13)
              Spacer(Modifier.height(unit * 10))
              val budget = snapshot.budget
              Caption("${budget.getString("percent")} ${snapshot.labels.getString("spent")}", unit)
              Spacer(Modifier.height(unit * 3))
              Figure(budget.getString("remaining"), unit)
              Caption(budget.getString("remainingCaption"), unit)
              Spacer(Modifier.height(unit * 5))
              Text("${today.spent} ${snapshot.todayLabel.lowercase()}", color = Grid.ink, maxLines = 1,
                fontSize = (unit.value * 16).sp, fontWeight = FontWeight.Medium, lineHeight = (unit.value * 20).sp)
            }
          } else {
            Week(snapshot, today, unit)
          }
          Box(Modifier.padding(top = unit * 176).height(unit * 44).widthIn(min = unit * 124, max = unit * 164)
            .clip(CircleShape).background(Grid.paper).clickable(onClick = onLog).padding(horizontal = unit * 10),
            contentAlignment = Alignment.Center) {
            val label = stringResource(R.string.log_expense)
            Text(label, color = Grid.inkOnPaper, fontWeight = FontWeight.Bold, maxLines = 1,
              fontSize = (unit.value * if (label.length > 14) 14 else 16).sp)
          }
        }
      }
      if (entries.isEmpty()) item { Caption(snapshot.labels.getString("empty"), unit) }
      var previous = date
      for (entry in entries) {
        val day = snapshot.day(entry.at)
        if (day != previous) {
          val title = when (day) {
            date -> snapshot.todayLabel
            date.minusDays(1) -> snapshot.labels.getString("yesterday")
            else -> entry.day.ifEmpty { day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.SHORT)) }
          }
          item {
            Box(Modifier.fillMaxWidth(0.82f).padding(top = 7.dp, bottom = 2.dp)) { Caption(title, unit) }
          }
        }
        item { EntryRow(entry, unit) }
        previous = day
      }
    }
  }
}

@Composable
private fun Orbit(snapshot: Snapshot, now: Long) {
  val budget = snapshot.budget
  val spent = budget.getDouble("spentFraction")
  val accent = if (budget.getBoolean("over")) Grid.over else Grid.accent
  Canvas(Modifier.fillMaxSize()) {
    val u = size.minDimension / 240
    fun tick(angle: Float, length: Float, color: androidx.compose.ui.graphics.Color) {
      rotate(angle) {
        drawLine(color, Offset(center.x, 10 * u), Offset(center.x, (10 + length) * u), 4 * u, StrokeCap.Round)
      }
    }
    repeat(60) { i -> tick(-130f + 260f * i / 59, 10f, if (i + 0.5 < spent * 60) accent else Grid.bar) }
    tick(-130f + 260f * snapshot.elapsed(now), 20f, Grid.ink)
  }
}

@Composable
private fun Week(snapshot: Snapshot, today: Today, unit: Dp) {
  Column(Modifier.padding(top = unit * 19), horizontalAlignment = Alignment.CenterHorizontally) {
    val days = today.days
    Caption(if (days.isEmpty()) snapshot.todayLabel else snapshot.labels.getString("week"), unit)
    Figure(today.spent, unit)
    if (days.isEmpty()) return@Column
    Caption("${snapshot.todayLabel} · ${snapshot.average} ${snapshot.labels.getString("average").lowercase()}", unit)
    Spacer(Modifier.height(unit * 7))
    val peak = days.maxOf { it.value }.coerceAtLeast(0.01)
    Row(Modifier.fillMaxWidth(0.76f)) {
      for ((index, day) in days.withIndex()) {
        val last = index == days.lastIndex
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
          Canvas(Modifier.width(unit * 16).height(unit * 51)) {
            val count = (day.value / peak * 10).toInt().coerceAtLeast(1)
            val step = size.height / 10
            repeat(count) { i ->
              drawRect(if (last) Grid.accent else Grid.bar, Offset(0f, size.height - (i + 1) * step),
                Size(size.width, step * 0.76f))
            }
          }
          Text(day.label, color = if (last) Grid.accent else Grid.muted, fontFamily = Grid.mono,
            fontSize = (unit.value * 13).sp, lineHeight = (unit.value * 17).sp)
        }
      }
    }
  }
}

@Composable
private fun Caption(text: String, unit: Dp) {
  Text(text, color = Grid.muted, fontSize = (unit.value * 14).sp, lineHeight = (unit.value * 18).sp,
    textAlign = TextAlign.Center, maxLines = 1)
}

@Composable
private fun Figure(text: String, unit: Dp) {
  Text(text, fontFamily = Grid.mono, fontWeight = FontWeight.Medium, color = Grid.ink, maxLines = 1,
    fontSize = (unit.value * minOf(30f, 292f / text.length)).sp, lineHeight = (unit.value * 36).sp)
}

@Composable
private fun EntryRow(entry: Entry, unit: Dp) {
  Row(Modifier.fillMaxWidth(0.82f).height(unit * 34), verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(4.dp)) {
    Mark(entry.emoji, entry.color)
    Text(entry.title, Modifier.weight(1f), color = Grid.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
      fontSize = (unit.value * 16).sp)
    Text((if (entry.income) "+" else "−") + entry.amount, color = if (entry.income) Grid.income else Grid.ink,
      fontFamily = Grid.mono, fontSize = (unit.value * 15).sp, maxLines = 1)
  }
}
