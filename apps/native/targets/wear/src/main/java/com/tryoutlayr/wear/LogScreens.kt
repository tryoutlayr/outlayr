package com.tryoutlayr.wear

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text

@Composable
fun AmountScreen(entry: AmountEntry, money: Money, edit: (AmountEntry) -> Unit, confirm: () -> Unit) {
  BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    val unit = minOf(maxWidth, maxHeight) / 240
    val ready = entry.units(money) > 0
    val backspace = stringResource(R.string.backspace)
    val next = stringResource(R.string.continue_label)
    Column(Modifier.padding(top = unit * 16), horizontalAlignment = Alignment.CenterHorizontally) {
      Row(Modifier.height(unit * 38), verticalAlignment = Alignment.CenterVertically) {
        val (typed, ghost) = entry.display(money)
        val label = buildAnnotatedString {
          append("−$typed")
          withStyle(SpanStyle(color = Grid.ghost)) { append(ghost) }
        }
        Amount(label, unit.text(25f), Modifier.widthIn(max = unit * 128))
        Box(Modifier.size(unit * 36).semantics { contentDescription = backspace }
          .clickable { edit(entry.backspace()) }, contentAlignment = Alignment.Center) {
          Canvas(Modifier.size(unit * 20, unit * 15)) {
            val w = size.width
            val h = size.height
            val edge = Path().apply {
              moveTo(0f, h / 2)
              lineTo(w * 0.28f, 0f)
              lineTo(w, 0f)
              lineTo(w, h)
              lineTo(w * 0.28f, h)
              close()
            }
            drawPath(edge, Grid.muted, style = Stroke(w * 0.08f))
            drawLine(Grid.muted, Offset(w * 0.43f, h * 0.27f), Offset(w * 0.77f, h * 0.73f), w * 0.08f)
            drawLine(Grid.muted, Offset(w * 0.77f, h * 0.27f), Offset(w * 0.43f, h * 0.73f), w * 0.08f)
          }
        }
      }
      repeat(4) { row ->
        Row(horizontalArrangement = Arrangement.spacedBy(unit * 4)) {
          repeat(3) { col ->
            val index = row * 3 + col
            val key = Modifier.size(unit * if (row == 3) 43 else 60, unit * 40).clip(CircleShape)
            if (index == 11) {
              Box(key.background(if (ready) Grid.accent else Grid.key).semantics { contentDescription = next }
                .clickable(enabled = ready, onClick = confirm), contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(unit * 14)) {
                  val color = if (ready) Grid.inkOnPaper else Grid.ghost
                  val w = size.width
                  val join = Offset(w * 0.34f, w * 0.8f)
                  drawLine(color, Offset(0f, w * 0.5f), join, w * 0.12f, StrokeCap.Round)
                  drawLine(color, join, Offset(w, w * 0.15f), w * 0.12f, StrokeCap.Round)
                }
              }
            } else if (index == 9 && money.minorUnits == 0) {
              Spacer(key)
            } else {
              val digit = if (index == 10) 0 else index + 1
              Box(key.background(Grid.key).clickable {
                edit(if (index == 9) entry.point(money) else entry.digit(digit, money))
              }, contentAlignment = Alignment.Center) {
                Text(if (index == 9) money.decimal else digit.toString(), color = Grid.ink,
                  fontFamily = Grid.mono, fontWeight = FontWeight.Medium, fontSize = unit.text(21f))
              }
            }
          }
        }
        Spacer(Modifier.height(unit * 4))
      }
    }
  }
}

@Composable
fun CategoryScreen(snapshot: Snapshot, pending: List<Write>, amount: String, pick: (Category) -> Unit) {
  val (income, expenses) = snapshot.categories.partition { it.income }
  val byId = expenses.associateBy { it.id }
  val recent = (pending.map { it.categoryId } + snapshot.entries.map { it.categoryId })
    .distinct().mapNotNull(byId::get).take(3)
  val sections = listOf("recent" to recent, "all" to expenses.filterNot { it in recent }, "income" to income)
  val list = rememberScalingLazyListState(initialCenterItemIndex = 2)
  ScreenScaffold(list, timeText = {}) {
    ScalingLazyColumn(
      modifier = Modifier.fillMaxSize(),
      state = list,
      contentPadding = PaddingValues(horizontal = 20.dp),
      scalingParams = RoundEdges,
      verticalArrangement = Arrangement.spacedBy(0.dp),
    ) {
      item { Amount(AnnotatedString("−$amount"), 22.sp, Modifier.fillMaxWidth(0.8f)) }
      for ((key, categories) in sections) {
        if (categories.isEmpty()) continue
        item {
          Text(snapshot.labels.getString(key).uppercase(), Modifier.fillMaxWidth().padding(vertical = 4.dp),
            color = Grid.muted, fontFamily = Grid.mono, fontSize = 12.sp)
        }
        for (category in categories) {
          item {
            Column(Modifier.fillMaxWidth().clickable { pick(category) }) {
              Spacer(Modifier.fillMaxWidth().height(1.dp).background(Grid.hairline))
              Row(Modifier.fillMaxWidth().heightIn(min = 47.dp).padding(vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Mark(category.emoji, category.color)
                Text(category.name, Modifier.weight(1f), color = Grid.ink, fontSize = 15.sp, maxLines = 2,
                  overflow = TextOverflow.Ellipsis)
                Text("›", color = Grid.subtle)
              }
            }
          }
        }
      }
    }
  }
}
