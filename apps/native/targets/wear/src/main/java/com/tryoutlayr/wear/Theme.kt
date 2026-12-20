package com.tryoutlayr.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Text

object Grid {
  val ink = Color(0xFFF2EFE8)
  val muted = Color(0xFFA8A093)
  val subtle = Color(0xFF968E80)
  val hairline = Color(0xFF353026)
  val bar = Color(0xFF4A463E)
  val ghost = Color(0xFF6B665C)
  val key = Color(0xFF1C1C1E)
  val income = Color(0xFF3FD99B)
  val over = Color(0xFFF17879)
  val accent = Color(0xFFEC603B)
  val paper = Color(0xFFF2F0EA)
  val inkOnPaper = Color(0xFF17150F)
  val mono = FontFamily(
    Font(R.font.geist_mono_regular),
    Font(R.font.geist_mono_medium, FontWeight.Medium),
  )
}

@Composable
fun Mark(emoji: String, color: String) {
  if (emoji.isNotBlank()) {
    Text(emoji, fontSize = 14.sp)
  } else {
    val tint = color.removePrefix("#").toIntOrNull(16)?.let { Color(it or 0xFF000000.toInt()) }
    Box(Modifier.size(6.dp).background(tint ?: Grid.muted, CircleShape))
  }
}
