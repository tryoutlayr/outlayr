import { createPicture, PaintStyle, Skia, TileMode } from "@shopify/react-native-skia";
import type { SkPicture } from "@shopify/react-native-skia";

const GROUPS = 4;
const PER_GROUP = 3;
const PITCH = 21;
const INSET = 28;
const WIRE = 5;

export const RING_RISE = 12;
const RING_DROP = 10;

const WIRE_LIGHT = ["#8c877b", "#f7f5f0", "#6b665a"];
const WIRE_DARK = ["#5a5344", "#d9d2c2", "#574f40"];

/** Wire rings through the page's top edge, at y 0. */
export function ringsPicture(width: number, dark: boolean): SkPicture {
    return createPicture(
        (canvas) => {
            const hole = Skia.Paint();
            hole.setAntiAlias(true);
            hole.setColor(Skia.Color(dark ? "#0d0c08" : "#4a463b"));
            const edge = Skia.Paint();
            edge.setAntiAlias(true);
            edge.setStyle(PaintStyle.Stroke);
            edge.setStrokeWidth(0.5);
            edge.setColor(Skia.Color(dark ? "rgba(0,0,0,0.6)" : "rgba(60,56,46,0.5)"));

            const span = PITCH * (PER_GROUP - 1);
            const step = (width - INSET * 2 - span) / (GROUPS - 1);
            for (let group = 0; group < GROUPS; group += 1) {
                for (let ring = 0; ring < PER_GROUP; ring += 1) {
                    const x = INSET + group * step + ring * PITCH;
                    canvas.drawCircle(x, RING_DROP, 4, hole);
                    const wire = Skia.Paint();
                    wire.setAntiAlias(true);
                    wire.setShader(
                        Skia.Shader.MakeLinearGradient(
                            Skia.Point(x - WIRE / 2, 0),
                            Skia.Point(x + WIRE / 2, 0),
                            (dark ? WIRE_DARK : WIRE_LIGHT).map((color) => Skia.Color(color)),
                            null,
                            TileMode.Clamp
                        )
                    );
                    const body = Skia.RRectXY(
                        Skia.XYWHRect(x - WIRE / 2, -RING_RISE, WIRE, RING_RISE + RING_DROP),
                        WIRE / 2,
                        WIRE / 2
                    );
                    canvas.drawRRect(body, wire);
                    canvas.drawRRect(body, edge);
                }
            }
        },
        { height: RING_RISE + RING_DROP + 8, width, x: 0, y: -RING_RISE }
    );
}
