/**
 * The opening view of the map.
 *
 * Not in WindMap.tsx, because App needs the same rectangle for the basin button and
 * a component module that also exports plain constants costs a fast-refresh warning
 * on every save for whoever is developing.
 *
 * Both framings are fixed constants. An earlier version re-framed once the followed
 * cyclone's position was known, which meant the map moved on its own after loading and
 * moved again if the reader picked a different system. A map that settles twice, on a
 * screen the reader is already looking at, is worse than a map that opens where it
 * said it would. The opening fit is therefore still the basin view; the one deliberate
 * camera move afterwards is a pan to the advisory-bearing storm, which keeps the zoom
 * the reader already has. A storm already at the centre of the basin view is left where
 * it is; merely being visible is not enough, because off-centre is still not where the
 * reader is being asked to look.
 */

/** The wide view, given as the left edge of the screen. */
const WEST = 105.0999
const SOUTH = 8.3333
const NORTH = 30.0715

/**
 * The close view: Hong Kong on the left edge, and 133.7E on the right.
 *
 * 133.7E is where 32W sat on the run this was measured against. It is a fixed
 * reference point, not a storm being chased, and it is written as a literal for that
 * reason: deriving it from the selected cyclone would make the opening view depend on
 * which system happened to be in the run.
 */
const CLOSE_WEST = 114.1694
const CLOSE_EAST = 133.7
/** Midpoint of the two anchors, which is what the derived latitude band is centred on. */
const CLOSE_MIDDLE_LATITUDE = 25.0

/**
 * Fractions of the view given over to the edges, on the close framing.
 *
 * Hong Kong was sitting exactly on the left edge, so a dot and a label cut in half by
 * the screen. A named place belongs inside the frame, not on its edge, and 32W wanted
 * the same at the other end. Fractional rather than a fixed padding, so it is a
 * proportion of the view on a 320px phone as much as on a 430px one, and so it cannot
 * eat so much of a small screen that the storm leaves the frame.
 */
const CLOSE_WEST_MARGIN = 0.06
const CLOSE_EAST_MARGIN = 0.04

/** Normalised Mercator y: 0 at the north edge of the world, 1 at the south. */
const mercatorY = (latitude: number): number =>
  (1 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / Math.PI) / 2

/** The inverse, needed because a fixed longitude still has to buy a latitude band. */
const mercatorLatitude = (y: number): number =>
  (Math.atan(Math.exp((1 - 2 * y) * Math.PI)) * 360) / Math.PI - 90

/**
 * Normalised world x: 0 at 180 west, 1 at 180 east.
 *
 * Wrapped rather than clamped, because the map is continuous across the antimeridian and a
 * point drawn at 1.02 is the same place as one drawn at 0.02. Everything the renderer draws --
 * particles and now the steering lines -- is placed in this space, so the two agree about
 * where a longitude is without either of them knowing about the other's units.
 */
export const longitudeToWorld = (longitude: number): number => {
  let world = (longitude + 180) / 360
  while (world < 0) world += 1
  while (world > 1) world -= 1
  return world
}

/** The Mercator limit, past which the projection diverges and y stops meaning anything. */
export const MERCATOR_LIMIT = 85.051129

/**
 * Normalised Mercator y, clamped short of the poles.
 *
 * Clamped rather than raw because `log(tan(...))` goes to infinity at 90, and a streamline
 * that reaches the pole would hand the renderer a y of several hundred and draw a line off the
 * edge of the world. The clamp is the edge of the projection, not an arbitrary cutoff.
 */
export const latitudeToWorld = (latitude: number): number => {
  const safe = Math.min(MERCATOR_LIMIT, Math.max(-MERCATOR_LIMIT, latitude))
  const sine = Math.sin((safe * Math.PI) / 180)
  return 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)
}

/** Anything taller than it is wide is a phone held upright, and gets the close view. */
export const isNarrow = (width: number, height: number): boolean => height > width

/**
 * The opening rectangle for a viewport of this size.
 *
 * A wide window gets the aspect-matched rectangle, so the specified latitudes land on
 * the top and bottom edges. A phone cannot use it: the wide framing across 390 pixels
 * puts Hong Kong in the left tenth and the rest of the basin past the right edge, so
 * the two things a reader came for are a dot and nothing. The close framing pins the
 * longitude and derives the latitude from the window's aspect, which keeps it a
 * constant longitude no matter how tall the phone is.
 */
export const initialBoundsFor = (
  width: number,
  height: number,
): [[number, number], [number, number]] => {
  const safeWidth = Math.max(1, width)
  const safeHeight = Math.max(1, height)

  if (isNarrow(safeWidth, safeHeight)) {
    // In y, north is the smaller number: the y axis runs downwards. So the corner
    // returned first has to be the *larger* y. Getting this backwards hands MapLibre
    // an inverted rectangle, which it does not throw on, it just fits the wrong thing.
    // Worked in world units, where 1 is the whole equator and the Mercator square is
    // also 1 tall, and only converted back to longitude at the end. Doing the margins
    // in degrees and the span in world units put the east edge a third of a degree
    // from Hong Kong, and the two anchors were 140km apart on screen instead of 1900.
    const contentFraction = 1 - CLOSE_WEST_MARGIN - CLOSE_EAST_MARGIN
    const hongKong = CLOSE_WEST / 360
    // The width is set by the two anchors and the margins, and is fixed: Hong Kong
    // and the reference point sit at CLOSE_WEST_MARGIN and 1 - CLOSE_EAST_MARGIN of the
    // view on every screen. The height then follows from the window's aspect, which is
    // what makes a taller phone show more latitude rather than more longitude.
    const worldWidth = (CLOSE_EAST - CLOSE_WEST) / 360 / contentFraction
    const worldHeight = worldWidth * (safeHeight / safeWidth)
    const centre = mercatorY(CLOSE_MIDDLE_LATITUDE)
    return [
      [
        (hongKong - worldWidth * CLOSE_WEST_MARGIN) * 360,
        mercatorLatitude(centre + worldHeight / 2),
      ],
      [
        (hongKong + worldWidth * (CLOSE_WEST_MARGIN + contentFraction)) * 360,
        mercatorLatitude(centre - worldHeight / 2),
      ],
    ]
  }

  const worldHeight = mercatorY(SOUTH) - mercatorY(NORTH)
  const worldWidth = worldHeight * (safeWidth / safeHeight)
  return [
    [WEST, SOUTH],
    [WEST + worldWidth * 360, NORTH],
  ]
}

/**
 * The middle of the opening rectangle, used to seed the camera before the exact fit.
 *
 * A compromise between the two framings, because this only decides what the first
 * painted frame looks like and the exact fit follows immediately. It is not a place a
 * reader will ever be left.
 */
export const INITIAL_CENTRE: [number, number] = [
  (WEST + 165) / 2,
  (SOUTH + NORTH) / 2,
]
