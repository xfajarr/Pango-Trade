/** Shimmering placeholder for a value that is still loading (oracle price, market stats). */
export function Skel({ w = 56 }: { w?: number }) {
  return <span className="skel" style={{ width: w }} aria-label="Loading" />;
}
