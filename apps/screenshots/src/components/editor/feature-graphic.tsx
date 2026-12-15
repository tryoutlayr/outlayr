"use client";
import * as React from "react";
import type { ElementId, Scene, Slide, Theme } from "@/lib/types";
import { img, useImageCache } from "@/lib/image-cache";
import { pickText } from "@/lib/locale";
import { slideColors } from "@/lib/contrast";
import { slideFontScales } from "@/lib/typography";
import { elementZ } from "@/lib/layouts";
import { HeadlineText } from "./editable-text";
import { shade } from "./scene-layers";
import { BrandIcon, SlideElements, SlideGlow, type EditHandlers } from "./slide-elements";

function Blob({
  cW,
  color,
  x,
  y,
  size,
  opacity = 0.4,
}: {
  cW: number;
  color: string;
  x: number;
  y: number;
  size: number;
  opacity?: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: `${x}%`,
        top: `${y}%`,
        width: `${size}%`,
        aspectRatio: "1 / 1",
        background: color,
        borderRadius: "50%",
        filter: `blur(${cW * 0.06}px)`,
        opacity,
        pointerEvents: "none",
      }}
    />
  );
}

export const FeatureGraphicCanvas = React.memo(function FeatureGraphicCanvas({
  slide,
  cW,
  theme,
  locale,
  appName,
  appIcon,
  editable,
  edit,
  screenNumber,
  cH,
  scene,
  selectedElementId,
  previewScale,
  hideEmpty,
}: {
  slide: Slide;
  cW: number;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  editable?: boolean;
  edit?: EditHandlers;
  screenNumber?: number;
  cH: number;
  scene: Scene;
  selectedElementId: ElementId | null;
  previewScale: number;
  hideEmpty?: boolean;
}) {
  useImageCache();
  const { headlineScale, appNameScale } = slideFontScales(slide);
  const inverted = slide.inverted ?? true;
  const bg = inverted ? theme.bgAlt : theme.bg;
  const colors = slideColors(theme, { ...slide, inverted });
  const captionZ = elementZ(slide, "caption");
  // An accent-coloured second line reads as a display headline, not a tagline.
  const displayHeadline = !!slide.headlineAccentColor;
  const headline = (
    <HeadlineText
      value={pickText(slide.headline, locale)}
      label={screenNumber ? `Tagline, screen ${screenNumber}` : "Tagline"}
      accentColor={slide.headlineAccentColor}
      editable={editable}
      onChange={edit?.onHeadlineChange}
      onFocus={() => edit?.onSelectElement?.("caption")}
      style={{
        fontSize: cW * 0.028 * headlineScale,
        color: colors.fg,
        fontWeight: scene.headlineWeight,
        opacity: displayHeadline ? 1 : 0.85,
        marginTop: cW * 0.012,
        lineHeight: displayHeadline ? 1.02 : 1.25,
        letterSpacing: displayHeadline ? "-0.02em" : undefined,
      }}
    />
  );
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        background: slide.backgroundColor || `linear-gradient(135deg, ${bg} 0%, ${shade(bg, -10)} 50%, ${theme.accent} 200%)`,
        display: "flex",
        alignItems: "center",
        padding: `0 ${cW * 0.06}px`,
        color: colors.fg,
      }}
    >
      <SlideGlow glow={slide.glow} cW={cW} cH={cH} />
      {scene.decoration !== "none" && (
        <Blob cW={cW} color={theme.accent} x={70} y={20} size={50} opacity={0.45} />
      )}
      {displayHeadline ? (
        <div style={{ zIndex: captionZ }}>
          <div style={{ display: "flex", alignItems: "center", gap: cW * 0.012, marginBottom: cW * 0.035 }}>
            <BrandIcon src={appIcon} size={cW * 0.044} accent={theme.accent} fg={colors.fg} fallback={appName} />
            <span style={{ fontSize: cW * 0.026 * appNameScale, fontWeight: 900, lineHeight: 1.1 }}>{appName || "App"}</span>
          </div>
          {headline}
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: cW * 0.03, zIndex: captionZ }}>
          {appIcon && img(appIcon) ? (
            <img
              src={img(appIcon)}
              alt=""
              style={{
                width: cW * 0.13,
                height: cW * 0.13,
                borderRadius: cW * 0.022,
                boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
              }}
              draggable={false}
            />
          ) : (
            <div
              aria-hidden
              style={{
                width: cW * 0.13,
                height: cW * 0.13,
                borderRadius: cW * 0.022,
                background: `linear-gradient(135deg, ${theme.accent}55, ${theme.accent})`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: colors.fg,
                fontWeight: 800,
                fontSize: cW * 0.07,
                boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
              }}
            >
              {(appName || "A").slice(0, 1).toUpperCase()}
            </div>
          )}
          <div>
            <div style={{ fontSize: cW * 0.06 * appNameScale, fontWeight: scene.brandLockup ? 900 : 800, lineHeight: 1.05 }}>
              {appName || "App"}
            </div>
            {headline}
          </div>
        </div>
      )}
      <SlideElements
        slide={slide}
        device="feature-graphic"
        orientation="portrait"
        scene={scene}
        theme={theme}
        locale={locale}
        editable={editable}
        edit={edit}
        selectedElementId={selectedElementId}
        previewScale={previewScale}
        hideEmpty={hideEmpty}
        screenNumber={screenNumber}
        screenX={0}
        boundsW={cW}
        boundsH={cH}
        allowCrossScreen
      />
    </div>
  );
});
