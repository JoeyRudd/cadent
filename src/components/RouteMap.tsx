"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { Map as StreetMap } from "maplibre-gl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { FOCUS_RING } from "@/components/iconButton";
import type { Route } from "@/lib/activities";
import { MAP_COLORS, mapStyle, type MapColors } from "@/lib/mapstyle";
import { subscribeTheme } from "@/lib/theme";

// Where the run went, on a street map: still on the page, so scrolling past never moves it, and full
// screen on a tap, to drag and zoom.
export function RouteMap({ routes, title, summary }: { routes: Route[]; title: string; summary: string }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  // Going back with the map open hides this page rather than removing it, and an open modal would go on
  // blocking taps on the page that's shown.
  useLayoutEffect(() => {
    const element = dialog.current!;
    return () => {
      element.close();
      setOpen(false);
    };
  }, []);

  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">Route</h2>
      <div className="relative h-60 overflow-hidden rounded-card">
        <Streets routes={routes} />
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label="Open the map full screen"
          onClick={() => {
            dialog.current!.showModal();
            setOpen(true);
          }}
          className={`absolute inset-0 z-1 w-full cursor-pointer rounded-card ${FOCUS_RING}`}
        />
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={id}
        onClose={() => setOpen(false)}
        className="h-dvh max-h-none w-full max-w-none bg-dialog text-ink"
      >
        <div className="flex h-full flex-col">
          <div className="relative flex-1">
            {open && <Streets routes={routes} full />}
            <button
              type="button"
              aria-label="Close the map"
              onClick={() => dialog.current!.close()}
              className={`absolute top-4 left-4 z-3 flex size-11 cursor-pointer items-center justify-center rounded-full bg-dialog text-ink shadow-md ${FOCUS_RING}`}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div className="relative z-3 -mt-8 rounded-t-sheet bg-dialog pb-safe">
            <div className="px-6 pt-5 pb-6">
              <h2 id={id} className="text-lg font-semibold">
                {title}
              </h2>
              <p className="text-sm text-muted">{summary}</p>
            </div>
          </div>
        </div>
      </dialog>
    </section>
  );
}

/** The map itself, filling its parent. `full` can be dragged and zoomed. */
function Streets({ routes, full = false }: { routes: Route[]; full?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // As text, so a refresh of the page with the same route leaves the map where it was dragged to.
  const text = JSON.stringify(routes);

  useEffect(() => {
    const element = box.current!;
    const lines = JSON.parse(text) as Route[];
    let map: StreetMap | undefined;
    let gone = false;

    // Loaded here, not with the page: it's large, and only a run with a route needs it.
    import("maplibre-gl")
      .then(({ AttributionControl, LngLatBounds, Map, setWorkerUrl }) => {
        if (gone) return;
        setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
        const bounds = new LngLatBounds();
        lines.flat().forEach((place) => bounds.extend(place));
        map = new Map({
          container: element,
          style: mapStyle(readColors(element), lines),
          bounds,
          // Clear of the close button above and the panel below; maxZoom for laps of a track.
          fitBoundsOptions: { padding: full ? { top: 80, right: 28, bottom: 64, left: 28 } : 28, maxZoom: 16 },
          interactive: full,
          dragRotate: false,
          touchPitch: false,
          attributionControl: false,
        });
        setFailed(false);
        map.touchZoomRotate.disableRotation();
        // OpenStreetMap's licence asks for the credit to show without a tap.
        map.addControl(new AttributionControl({ compact: false }), full ? "top-right" : "bottom-right");
      })
      .catch((error) => {
        console.error("Couldn't show the map", error);
        if (!gone) setFailed(true);
      });

    const recolor = () => map?.setStyle(mapStyle(readColors(element), lines));
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", recolor);
    const unsubscribe = subscribeTheme(recolor);
    return () => {
      gone = true;
      dark.removeEventListener("change", recolor);
      unsubscribe();
      map?.remove();
    };
  }, [text, full]);

  return (
    <div className="absolute inset-0 bg-map-land">
      <div ref={box} className="size-full" />
      {failed && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">The map can&apos;t be shown here.</p>}
    </div>
  );
}

/** The map's colour tokens as they look now: MapLibre can't read CSS variables or light-dark(). */
function readColors(element: HTMLElement): MapColors {
  const probe = element.ownerDocument.createElement("span");
  element.append(probe);
  const colors = Object.fromEntries(
    MAP_COLORS.map((token) => {
      probe.style.color = `var(--color-${token})`;
      return [token, getComputedStyle(probe).color];
    }),
  ) as MapColors;
  probe.remove();
  return colors;
}
