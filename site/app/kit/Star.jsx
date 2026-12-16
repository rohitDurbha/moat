// The mark of Moat, a nine pointed fort in its ring of water.
import { starFort } from "../moat/field.js";

const path = (r, depth) => "M" + starFort(9, r, { depth, flank: 0.2 }).map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L") + "Z";
const WATER = path(22, 0.84), LAND = path(13.5, 0.74);

export const Star = ({ size = 34, level }) => (
  <svg viewBox="-24 -24 48 48" width={size} height={size} aria-hidden="true">
    <path d={WATER} fill="var(--deep)" strokeLinejoin="round" stroke="var(--deep)" strokeWidth="3" />
    <path d={LAND} fill="#fff" stroke="#000" strokeWidth="1.6" strokeLinejoin="round" />
    {level === undefined ? <circle r="3.6" /> : <rect x="-3.4" y="-3.4" width="6.8" height="6.8" rx="1" />}
  </svg>
);
