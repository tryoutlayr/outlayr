import { Image } from "expo-image";
import { View } from "react-native";

import oriWave from "@/assets/images/ori/wave.webp";

const DRAWN = { large: 150, medium: 125, small: 105 } as const;
/** The drawing's own margins are empty, so the words may come this close. */
const ROOM = { large: "w-25", medium: "w-27.5", small: "w-18" } as const;

/** Ori at the corner of the red top, standing below its edge. */
export function AccountOri({ size = "large" }: { size?: keyof typeof DRAWN }) {
    return (
        <View className={`h-15.5 ${ROOM[size]}`}>
            <Image
                contentFit="contain"
                source={oriWave}
                style={{ bottom: -44, height: DRAWN[size], position: "absolute", right: -14, width: DRAWN[size] }}
            />
        </View>
    );
}
