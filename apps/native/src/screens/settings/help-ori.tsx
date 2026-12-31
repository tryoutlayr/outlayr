import { Image } from "expo-image";
import { View } from "react-native";

import oriIdea from "@/assets/images/ori/idea.webp";

/** Ori with her bulb, as tall as the header's clipped top allows. */
export function HelpOri() {
    return (
        <View className="h-20 w-21">
            <Image
                contentFit="contain"
                source={oriIdea}
                style={{ bottom: -12, height: 100, position: "absolute", right: 6, width: 72 }}
            />
        </View>
    );
}
