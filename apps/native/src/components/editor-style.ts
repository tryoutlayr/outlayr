import { Animation } from "@expo/ui/swift-ui/modifiers";

import { LAUNCH_SPRING, RETURN_SPRING } from "@/contexts/identity-draft-context";
import { swiftUISpring } from "@/theme/motion";

export const FORM_BLUR_RADIUS = 8;
// The hero flies on Reanimated and this blur on SwiftUI; converting the same springs keeps them on one curve.
export const FLY_UP = Animation.spring(swiftUISpring(LAUNCH_SPRING));
export const FLY_BACK = Animation.spring(swiftUISpring(RETURN_SPRING));

// `UINavigationBar` in this form sheet reports y=16 (react-native-screens' grabber band) and a height of 54.
export const HEADER_HEIGHT = 70;
// 24pt under the bar, less the 6pt the hero's ring adds above its tile.
export const HERO_TOP_PADDING = 18;
// 28pt, less the 6pt the ring adds under the tile.
export const HERO_BOTTOM_PADDING = 22;
export const FORM_TOP_MARGIN = 8;

export const CAPTION_CLEARANCE = 24;
export const CTA_BOTTOM_PADDING = 8;
/** What `.controlSize(.large)` on a bordered-prominent button measures. */
export const CTA_HEIGHT = 50;
