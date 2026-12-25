import type { ReactNode } from "react";
import { StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";

export function SectionHeading({ children, textColor }: { children: ReactNode; textColor: string }) {
    return (
        <Text
            accessibilityRole="header"
            className={cn("text-title android:font-sans-medium ios:font-sans-bold", textColor)}
            style={styles.heading}
        >
            {children}
        </Text>
    );
}

const styles = StyleSheet.create({
    heading: { marginBottom: 6 },
});
