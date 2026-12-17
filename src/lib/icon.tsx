// The app icon drawn as an image, for the home screen (apple-icon.tsx and the
// pwa-icon route that manifest.ts lists). Server-only. src/app/icon.svg draws the same mark.

import { ImageResponse } from "next/og";

import { ICON_COLORS } from "./theme";

/** A square PNG `size` px wide. `maskable` keeps the mark inside the middle 60% so Android can crop it to any shape. */
export function iconImage(size: number, maskable = false): ImageResponse {
  const mark = size * (maskable ? 0.6 : 0.78);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: ICON_COLORS.background,
        }}
      >
        {/* The lap ring: an open ring with a dot running into the gap. */}
        <svg width={mark} height={mark} viewBox="0 0 64 64">
          <path
            d="M44.73 19.27A18 18 0 1 0 44.73 44.73"
            fill="none"
            stroke={ICON_COLORS.mark}
            strokeWidth={7}
            strokeLinecap="round"
          />
          <circle cx={51} cy={32} r={4.5} fill={ICON_COLORS.mark} />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
