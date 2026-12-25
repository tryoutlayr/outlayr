import { Skia } from "@shopify/react-native-skia";

/** Corner tilt of the fold at mid-turn, in radians. */
const TILT = 0.088;
/** Share of the turn spent rolling up to the rings; the rest drops the sheet behind them. */
const ROLL_SHARE = 0.72;

export interface CurlUniforms {
    [name: string]: number | number[];
    back: number[];
    dark: number;
    fall: number;
    fold: number;
    normal: number[];
    radius: number;
    size: number[];
    squash: number;
}

/** `turn` 0 is the sheet lying flat, 1 is the sheet gone behind the rings. */
export function curlUniforms(turn: number, width: number, height: number, back: number[], dark: boolean): CurlUniforms {
    "worklet";
    const roll = Math.min(1, turn / ROLL_SHARE);
    const fall = Math.max(0, (turn - ROLL_SHARE) / (1 - ROLL_SHARE));
    const tilt = TILT * Math.sin(Math.PI * Math.min(1, roll * 0.92 + 0.08));
    const widest = height * 0.23;
    const radius = fall > 0 ? widest * (1 - fall) : 10 + (widest - 10) * roll * roll * (3 - 2 * roll);
    return {
        back,
        dark: dark ? 1 : 0,
        fall,
        fold: (height + width * 0.5 * Math.sin(tilt)) * (1 - roll),
        normal: [Math.sin(tilt), Math.cos(tilt)],
        radius: Math.max(0.6, radius),
        size: [width, height],
        squash: Math.max(0.002, Math.cos((fall * Math.PI) / 2) ** 2.5),
    };
}

const SHARED = `
uniform shader page;
uniform float2 size;
uniform float2 normal;
uniform float3 back;
uniform float fold;
uniform float radius;
uniform float squash;
uniform float fall;
uniform float dark;

const float PI = 3.14159265;

float along(float2 q) { return q.y * normal.y + (q.x - size.x * 0.5) * normal.x; }

// Paper nearer the eye is drawn larger, around a point in the upper page.
float2 lifted(float2 q, float height) {
    float2 eye = float2(size.x * 0.5, size.y * 0.35);
    return eye + (q - eye) / (1.0 + height * 0.0004);
}
`;

// The part still on the pad, bending up as it nears the fold, plus the shadow the roll throws on the page below.
const LYING = `${SHARED}
half4 main(float2 q) {
    float p = along(q) - fold;
    if (p <= 0.0) { return page.eval(q); }
    float shade = 0.34 * exp(-max(0.0, p - radius) / (9.0 + radius * 0.55))
        * (1.0 - fall) * smoothstep(0.0, size.y * 0.12, size.y - fold);
    half4 shadow = half4(0.0, 0.0, 0.0, shade * page.eval(q).a);
    float rise = radius * (1.0 - sqrt(max(0.0, 1.0 - p * p / (radius * radius))));
    float2 near = lifted(q, rise);
    // Tested after lifting, as the roll is, so both faces end on the same edge.
    float s = max(0.0, along(near) - fold);
    if (s > radius) { return shadow; }
    float bend = asin(clamp(s / radius, 0.0, 1.0));
    half4 face = page.eval(near + normal * (radius * bend - s));
    face.rgb *= half(mix(1.0, 0.8, bend / (PI * 0.5)));
    return face + shadow * (1.0 - face.a);
}`;

// The blank back of the sheet: over the top of the roll, then flat above it.
const ROLLED = `${SHARED}
// A dark page shows no shading of its own, so its back catches light instead.
half3 paper(float light) {
    return half3(back * light * (1.0 - 0.10 * fall) * mix(1.0, 1.55, dark) + 0.012 * dark);
}
half4 sheet(float2 q0) {
    float2 q = lifted(q0, 2.0 * radius);
    float p = along(q) - fold;
    if (p <= 0.0) {
        float arc = PI * radius - p / squash;
        float a = page.eval(q + normal * (arc - p)).a;
        float light = mix(0.955, 1.0, clamp(-p / (size.y * 0.45), 0.0, 1.0));
        return half4(paper(light), 1.0) * half(a);
    }
    q = lifted(q0, radius * (1.0 + sqrt(max(0.0, 1.0 - p * p / (radius * radius)))));
    p = along(q) - fold;
    if (p > radius + 0.5) { return half4(0.0); }
    float bend = asin(clamp(p / radius, 0.0, 1.0));
    float a = page.eval(q + normal * (radius * (PI - bend) - p)).a * clamp(radius - p + 0.5, 0.0, 1.0);
    float light = mix(0.955, 0.76, pow(bend / (PI * 0.5), 1.6));
    return half4(paper(light), 1.0) * half(a);
}
half4 main(float2 q) {
    half4 c = sheet(q);
    if (c.a > 0.995) { return c; }
    float near = sheet(q + float2(6.0, 2.0)).a + sheet(q + float2(-6.0, 2.0)).a
        + sheet(q + float2(0.0, 6.0)).a + sheet(q + float2(0.0, -4.0)).a;
    half4 shadow = half4(0.0, 0.0, 0.0, half(near * 0.022 * (1.0 + dark) * (1.0 - fall)));
    return c + shadow * (1.0 - c.a);
}`;

function compile(source: string) {
    const effect = Skia.RuntimeEffect.Make(source);
    if (effect === null) {
        throw new Error("The page curl shader did not compile");
    }
    return effect;
}

export const lyingSheet = compile(LYING);
export const rolledSheet = compile(ROLLED);
