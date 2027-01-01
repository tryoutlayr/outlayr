import { withMainActivity } from "expo/config-plugins";
import type { ConfigPlugin } from "expo/config-plugins";

const CLASS = "class MainActivity : ReactActivity() {\n";

const TELL_COVER = `  @androidx.annotation.RequiresApi(android.os.Build.VERSION_CODES.Q)
  override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
    super.onTopResumedActivityChanged(isTopResumedActivity)
    expo.modules.privacycover.PrivacyCover.inFront(isTopResumedActivity)
  }

`;

// The recent apps show Outlayr live, before Android pauses it. Only the activity itself hears that it lost the front.
const withAndroidPrivacyCover: ConfigPlugin = (config) =>
    withMainActivity(config, (activityConfig) => {
        const { contents } = activityConfig.modResults;
        if (contents.includes(TELL_COVER)) {
            return activityConfig;
        }
        if (!contents.includes(CLASS)) {
            throw new Error("with-android-privacy-cover: MainActivity changed, the cover would miss the recent apps");
        }
        activityConfig.modResults.contents = contents.replace(CLASS, CLASS + TELL_COVER);
        return activityConfig;
    });

export default withAndroidPrivacyCover;
