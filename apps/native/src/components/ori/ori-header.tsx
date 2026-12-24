import { Image } from "expo-image";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { OriSlot, OriWords, QUICK_IN, useOriMeasure } from "./ori-stage";

export interface OriPhoto {
    height: number;
    uri: string;
    width: number;
}

const PHOTO_BOX = { height: 94, width: 72 };

function thumbnailSize({ height, width }: OriPhoto) {
    if (!(height > 0 && width > 0)) {
        return PHOTO_BOX;
    }
    const scale = Math.min(PHOTO_BOX.height / height, PHOTO_BOX.width / width);
    return { height: height * scale, width: width * scale };
}

export function OriHeader({ photo = null, text }: { photo?: OriPhoto | null; text: string }) {
    const measure = useOriMeasure();
    return (
        <View onLayout={measure}>
            <View className="flex-row items-center gap-3 px-5 pt-8 pb-4">
                <OriSlot size={44} />
                <Animated.View className="flex-1 flex-row" entering={QUICK_IN}>
                    <OriWords text={text} />
                </Animated.View>
                {photo === null ? null : (
                    <Animated.View entering={QUICK_IN}>
                        <Image
                            accessible={false}
                            contentFit="cover"
                            source={{ uri: photo.uri }}
                            style={{ ...thumbnailSize(photo), borderRadius: 8 }}
                        />
                    </Animated.View>
                )}
            </View>
            <View className="bg-border mx-5 h-px" />
        </View>
    );
}
