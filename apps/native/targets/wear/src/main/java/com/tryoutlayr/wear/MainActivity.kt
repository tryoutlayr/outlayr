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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.SwipeToDismissBox
import androidx.wear.compose.material3.Text
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class Screen(val back: Screen?) { Today(null), Amount(Today), Category(Amount) }
data class Fixture(val snapshot: Snapshot, val screen: Screen, val entry: AmountEntry)

class MainActivity : ComponentActivity() {
  private lateinit var link: PhoneLink

  override fun onCreate(savedInstanceState: Bundle?) {
    installSplashScreen()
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
  var screen by rememberSaveable { mutableStateOf(initial?.screen ?: Screen.Today) }
  var entry by rememberSaveable { mutableStateOf(initial?.entry ?: AmountEntry()) }
  var money by rememberSaveable { mutableStateOf(snapshot.money) }
  // Saved with the draft, so a pick repeated after the activity restarts mid-save cannot log twice.
  var draft by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
  var saving by remember { mutableStateOf(false) }
  val scope = rememberCoroutineScope()
  val view = LocalView.current
  val back = screen.back
  BackHandler(back != null) { back?.let { screen = it } }
  // Before Wear OS 6 the system's own swipe finishes the activity, so the keypad would lose its amount.
  SwipeToDismissBox({ back?.let { screen = it } }, backgroundKey = back ?: "none", contentKey = screen,
    userSwipeEnabled = back != null) { isBackground ->
    when (if (isBackground) back else screen) {
      null -> Unit
      Screen.Today -> TodayScreen(snapshot, pending) {
        money = snapshot.money
        entry = AmountEntry()
        draft = UUID.randomUUID().toString()
        screen = Screen.Amount
      }
      Screen.Amount -> AmountScreen(entry, money, { entry = it }) { screen = Screen.Category }
      Screen.Category -> {
        val amount = entry.units(money).toDouble() / money.scale
        CategoryScreen(snapshot, pending, money.format(amount)) { category ->
          if (!saving) {
            saving = true
            scope.launch {
              val saved = withContext(Dispatchers.IO) { link.log(Write(draft, category, amount)) }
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
}
