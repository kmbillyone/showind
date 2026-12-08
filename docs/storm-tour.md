# Storm analysis tour

The guided tour is a step-by-step forecast analysis for one storm. It is built from the
existing forecast, advisory, ensemble and `environment.json` documents; it adds no new
MapLibre layer.

All Chinese copy follows the formal written-Chinese rule in `docs/copy-style.md`. Do not
introduce colloquial Cantonese in tour templates, interface strings or future AI content.

## Data and generation

- `src/lib/environment.ts` validates the optional `environment.json` written by the AI
  advisory worker. It carries the key steps, bilingual segment text, factors, causes and
  confidence.
- `src/lib/tour/buildTour.ts` turns a `TropicalStorm` into a `Tour` of ordered slides.
  When a valid environment document exists, one slide is generated per AI segment; the
  old event detector is the fallback.
- The first slide is always an overview: 10 m wind plus the observed and forecast tracks.
  The satellite structure slide follows when an observation and covering product exist.
  There is no separate Hong Kong impact slide; Hong Kong impact wording can be added to
  future AI segments.
- `src/lib/tour/templates.ts` owns the bilingual copy. Missing measurements omit the
  sentence rather than printing a placeholder.
- `src/lib/tour/overrides.ts` is the hand-written override table, keyed by storm id and
  slide id. It is empty until a particular storm needs a custom briefing.
- `?tour=<stormId>&slide=<n>` opens the generated tour directly. The URL is updated as
  the reader moves between slides and cleared when the tour is closed.

## What a slide can show

The app paints one primary model field at a time. A tour slide therefore names a set
of concept layers (`wind10m`, `rain6h`, `steering500`, `probability`, …); the registry
in `src/lib/tour/layers.ts` chooses the first available field and exposes the rest as
layer chips. This is the deliberate v1 scope: it avoids a second raster pipeline and
keeps the tour from inventing a combined product the rest of the app cannot explain.

Existing overlays are used unchanged: the forecast track, ensemble member lines and
the tour's own Hong Kong distance marker/line (drawn in the callout SVG).

### AI segment slides

AI segment slides use the accepted `segments[].textZh` / `textEn` as the panel body. They
do not repeat a generic "how to read this layer" section: the tour is an analysis of the
forecast, not a layer tutorial. The overview uses the first advisory section and the
satellite slide uses the second section; both keep a source/imagery meta line below the
title. Terms such as 副熱帶高壓脊, 脊線, 風切 and 海面溫度 are rendered as orange links to
the related map layer. The old layer-chip row and provenance footer are removed.

### Satellite structure slide

When the independent satellite worker has an observation for the selected storm, and
the observation's product covers the storm, the second slide is a **satellite structure**
slide. It selects the product, waits for the GIBS time index,
seeks the frame nearest the observation, and highlights the centre, eye and cold-cloud
centroid with callouts. If the product or its frames are unavailable, the slide falls
back to the wind field rather than leaving the map blank.

## Deliberately not in v1

- Wind-radii rings, storm surge and warning-signal areas: the app has no layer or
  structured warning-signal feed for them.
- Landfall detection from a land mask: a landfall slide is generated only when the
  advisory exposes a structured landfall offset. Otherwise it is omitted.
- Severe-storm mode: there is no structured HKO warning-signal state in the client or
  packet, so the mode stays neutral rather than guessing from prose.
- Auto-play and the first-entry typing effect.
- A user-editable tour editor.

## State restoration

`App.tsx` captures a `TourSnapshot` before the first slide: camera, playhead, playback,
selected storm, panel/picker state, the chosen field, satellite settings, opacity and
mask controls, and the probe. Closing the tour restores all of it; the completion
dialog can instead keep the final slide's field/time/camera while restoring the app
chrome.

## Satellite statistics

The satellite slide draws the annotated polygons from the satellite analysis over the map
and keeps the eye/convection callouts. Desktop shows the eye, cloud-top, CDO and frame
quality statistics inline; mobile shows a "衞星統計" button that opens the same figures in
a popover.

## Verification

- `src/lib/tour/*.test.ts` covers generation, URL handling, layer resolution and
  callout placement.
- `e2e/tour.spec.ts` covers entry, navigation, restoration, refocus, deep links,
  mobile layout and reduced motion.
