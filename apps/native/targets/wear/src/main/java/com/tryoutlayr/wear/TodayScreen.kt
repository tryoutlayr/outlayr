package com.tryoutlayr.wear

import android.text.format.DateFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListAnchorType
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date
import kotlinx.coroutines.delay

private const val ROW = 0.78f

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
fun TodayScreen(snapshot: Snapshot, pending: List<Write>, onLog: () -> Unit) {
  val now = clockTime()
  val today = snapshot.today(now, pending)
  val date = snapshot.day(now)
  val entries = pending.map { it.entry(snapshot) } + snapshot.entries
  val list = rememberScalingLazyListState(initialCenterItemIndex = 0)
  ScreenScaffold(list, timeText = {}) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
      val diameter = minOf(maxWidth, maxHeight)
      val unit = diameter / 240
      ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = list,
        contentPadding = PaddingValues(bottom = diameter * 0.31f),
        verticalArrangement = Arrangement.spacedBy(0.dp),
        scalingParams = RoundEdges,
        anchorType = ScalingLazyListAnchorType.ItemStart,
        autoCentering = null,
      ) {
        item {
          Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            val budget = snapshot.current(now)
            if (budget) Orbit(snapshot, now, Modifier.size(diameter))
            Column(Modifier.heightIn(min = diameter).padding(top = unit * if (budget) 30 else 18, bottom = unit * 10),
              horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.SpaceBetween) {
              if (budget) Budget(snapshot, today, now, unit) else Week(snapshot, today, unit)
              LogButton(unit, onLog)
            }
          }
        }
        if (entries.isEmpty()) item { Caption(snapshot.labels.getString("empty"), unit, Modifier.fillMaxWidth(0.72f)) }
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
              Box(Modifier.fillMaxWidth(ROW).padding(top = 7.dp, bottom = 2.dp)) { Caption(title, unit) }
            }
          }
          item { EntryRow(entry, unit) }
          previous = day
        }
      }
    }
  }
}

@Composable
private fun LogButton(unit: Dp, onLog: () -> Unit) {
  Box(Modifier.heightIn(min = 48.dp).clickable(onClick = onLog), contentAlignment = Alignment.Center) {
    Box(Modifier.heightIn(min = 40.dp).widthIn(min = unit * 124, max = unit * 140)
      .clip(CircleShape).background(Grid.paper).padding(horizontal = unit * 10, vertical = 2.dp),
      contentAlignment = Alignment.Center) {
      Text(stringResource(R.string.log_expense), color = Grid.inkOnPaper, fontWeight = FontWeight.Bold,
        fontSize = unit.text(15f), lineHeight = 1.1.em, textAlign = TextAlign.Center)
    }
  }
}

@Composable
private fun Budget(snapshot: Snapshot, today: Today, now: Long, unit: Dp) {
  val budget = snapshot.budget
  Text(DateFormat.getTimeFormat(LocalContext.current).format(Date(now)), color = Grid.ink,
    fontSize = unit.text(13f), lineHeight = 1.15.em, fontWeight = FontWeight.Medium)
  Column(horizontalAlignment = Alignment.CenterHorizontally) {
    Caption("${budget.getString("percent")} ${snapshot.labels.getString("spent")}", unit)
    Amount(AnnotatedString(budget.getString("remaining")), unit.text(30f), Modifier.widthIn(max = unit * 180))
    Caption(budget.getString("remainingCaption"), unit)
  }
  Text("${today.spent} ${snapshot.todayLabel.lowercase()}", Modifier.widthIn(max = unit * 176), color = Grid.ink,
    fontSize = unit.text(16f), fontWeight = FontWeight.Medium, lineHeight = 1.2.em, textAlign = TextAlign.Center)
}

@Composable
private fun Orbit(snapshot: Snapshot, now: Long, modifier: Modifier) {
  val budget = snapshot.budget
  val spent = budget.getDouble("spentFraction")
  val accent = if (budget.getBoolean("over")) Grid.over else Grid.accent
  Canvas(modifier) {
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
  val days = today.days
  Column(horizontalAlignment = Alignment.CenterHorizontally) {
    Caption(if (days.isEmpty()) snapshot.todayLabel else snapshot.labels.getString("week"), unit,
      Modifier.widthIn(max = unit * 136))
    Amount(AnnotatedString(today.spent), unit.text(30f), Modifier.widthIn(max = unit * 164))
    if (days.isNotEmpty()) {
      val label = snapshot.todayLabel.lowercase().replaceFirstChar(Char::uppercase)
      Caption("$label · ${snapshot.average} ${snapshot.labels.getString("average").lowercase()}", unit,
        Modifier.widthIn(max = unit * 210))
    }
  }
  if (days.isEmpty()) return
  val peak = days.maxOf { it.value }.coerceAtLeast(0.01)
  // Larger text takes its room from the bars, so the button stays on the first screen.
  val bars = unit * 48 / LocalDensity.current.fontScale.coerceAtLeast(1f)
  Row(Modifier.fillMaxWidth(0.76f)) {
    for ((index, day) in days.withIndex()) {
      val last = index == days.lastIndex
      Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Canvas(Modifier.width(unit * 16).height(bars)) {
          val count = (day.value / peak * 10).toInt().coerceAtLeast(1)
          val step = size.height / 10
          repeat(count) { i ->
            drawRect(if (last) Grid.accent else Grid.bar, Offset(0f, size.height - (i + 1) * step),
              Size(size.width, step * 0.76f))
          }
        }
        Text(day.label, color = if (last) Grid.accent else Grid.muted, fontFamily = Grid.mono,
          fontSize = unit.text(13f), lineHeight = 1.2.em)
      }
    }
  }
}

@Composable
private fun Caption(text: String, unit: Dp, modifier: Modifier = Modifier) {
  Text(text, modifier, color = Grid.muted, fontSize = unit.text(14f), lineHeight = 1.2.em, textAlign = TextAlign.Center)
}

@Composable
private fun EntryRow(entry: Entry, unit: Dp) {
  // The amount drops below the title when a large font or a long currency leaves no room beside it.
  FlowRow(Modifier.fillMaxWidth(ROW).heightIn(min = 34.dp).padding(vertical = 3.dp),
    horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.Center,
    itemVerticalAlignment = Alignment.CenterVertically) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      Mark(entry.emoji, entry.color)
      Text(entry.title, color = Grid.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = unit.text(16f))
    }
    // FlowRow measures the longest unbroken run, so a space after the currency would keep a long amount beside the title.
    val amount = (if (entry.income) "+" else "−") + entry.amount.replace(' ', '\u00A0')
    Amount(AnnotatedString(amount), unit.text(15f), Modifier.weight(1f),
      if (entry.income) Grid.income else Grid.ink, TextAlign.End)
  }
}
