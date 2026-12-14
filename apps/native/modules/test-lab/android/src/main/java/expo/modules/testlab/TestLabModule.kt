package expo.modules.testlab

import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TestLabModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TestLab")

    // Firebase Test Lab, which runs Play's pre-launch reports, sets this on every device it drives.
    Constant("isTestLab") {
      val resolver = appContext.reactContext?.contentResolver ?: return@Constant false
      Settings.System.getString(resolver, "firebase.test.lab") == "true"
    }
  }
}
