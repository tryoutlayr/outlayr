package com.tryoutlayr.wear

import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class Screen { Today, Amount, Category }
data class Fixture(val snapshot: Snapshot, val screen: Screen, val entry: AmountEntry)

class MainActivity : ComponentActivity() {
  private lateinit var link: PhoneLink

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val sample = fixture(intent)
    link = sample?.let { PhoneLink.preview(this, it.snapshot) } ?: PhoneLink.get(this)
    setContent {
      MaterialTheme {
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
          val ledger by link.ledger.collectAsState()
          val snapshot = ledger.snapshot
          if (snapshot == null) {
            Text(stringResource(R.string.waiting), Modifier.fillMaxWidth(0.72f), color = Grid.ink, textAlign = TextAlign.Center)
          } else {
            WatchApp(link, snapshot, ledger.pending, sample)
          }
        }
      }
    }
  }

  override fun onResume() {
    super.onResume()
    link.refresh()
  }
}

@Composable
private fun WatchApp(link: PhoneLink, snapshot: Snapshot, pending: List<Write>, initial: Fixture?) {
  var screen by remember { mutableStateOf(initial?.screen ?: Screen.Today) }
  var entry by remember { mutableStateOf(initial?.entry ?: AmountEntry()) }
  var money by remember { mutableStateOf(snapshot.money) }
  var saving by remember { mutableStateOf(false) }
  val scope = rememberCoroutineScope()
  val view = LocalView.current
  BackHandler(screen != Screen.Today) {
    screen = if (screen == Screen.Category) Screen.Amount else Screen.Today
  }
  when (screen) {
    Screen.Today -> TodayScreen(snapshot, pending) {
      money = snapshot.money
      entry = AmountEntry()
      screen = Screen.Amount
    }
    Screen.Amount -> AmountScreen(entry, money, { entry = it }) { screen = Screen.Category }
    Screen.Category -> {
      val amount = entry.units(money).toDouble() / money.scale
      CategoryScreen(snapshot, pending, money.format(amount)) { category ->
        if (!saving) {
          saving = true
          scope.launch {
            val saved = withContext(Dispatchers.IO) { link.log(Write(category, amount)) }
            if (saved) {
              view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
              screen = Screen.Today
            } else {
              Toast.makeText(view.context, R.string.save_failed, Toast.LENGTH_SHORT).show()
            }
            saving = false
          }
        }
      }
    }
  }
}
