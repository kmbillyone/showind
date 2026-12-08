/**
 * A hurricane, shared by the storm markers and the button that reopens the storm picker
 * once the advisory panel is closed, so the two entries into an advisory carry the same
 * symbol.
 *
 * The filled two-armed swirl follows Material Design Icons' weather-hurricane. An outlined
 * pair of arcs at the 14px of a map chip reads as an eye; the filled form keeps both arms
 * and the calm centre legible at that size and at the 24px of the corner button.
 */
export const TyphoonGlyph = ({
  size = 14,
  className,
}: {
  size?: number
  className?: string
}) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M15 6.79c1.86 1.07 3 3.06 3 5.21C18 22 6 22 6 22c1.25-.94 2.38-2.05 3.34-3.29a.99.99 0 0 0-.34-1.5C7.14 16.14 6 14.15 6 12C6 2 18 2 18 2c-1.25.94-2.38 2.05-3.34 3.29a.99.99 0 0 0 .34 1.5M12 14a2 2 0 0 0 2-2a2 2 0 0 0-2-2a2 2 0 0 0-2 2a2 2 0 0 0 2 2" />
  </svg>
)
