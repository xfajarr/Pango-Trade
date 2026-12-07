// Original pixel snail mascot. Drawn as SVG rects from a character map.

const MAP = [
  "..................KKK..KKK",
  "..................KWP..KWP",
  "..................KKK..KKK",
  "...................K....K.",
  "......KKKKKK.......K....K.",
  "....KKSSSSSSKK....KKKKKKK.",
  "...KSSHHSSSSSSK..KBBBBBBBK",
  "..KSSHSSKKKKSSSK.KBBBBBBBK",
  "..KSHSSKSSSSKSSSKKBBBbBBBK",
  ".KSSHSKSSKKSSKSSKBBBBBBBK.",
  ".KSSSSKSKSSKSKSSKGGGGGGGK.",
  ".KSSSSKSSKKSSKSSKBBBBBBBK.",
  ".KsSSSSKSSSSKSSsKBBBBBBBK.",
  "..KsSSSSKKKKSSsKBBBBBBBK..",
  "..KKssSSSSSSssKKBBBBBBBK..",
  "KKBBKKKsssssKKBBBBBBBBK...",
  "KbBBBBBKKKKKBBBBBBBBBBK...",
  ".KKKKKKKKKKKKKKKKKKKKKK...",
];

type Pal = Record<string, string>;
export const PALETTES = {
  amethyst: { K: "#120a22", S: "#9a6fd6", H: "#cdb3ef", s: "#6a3fae", B: "#d8dbe0", b: "#8a8f98", G: "#6a3fae", W: "#ffffff", P: "#050506" },
  silver: { K: "#0d0e10", S: "#d8dbe0", H: "#ffffff", s: "#8a8f98", B: "#cdb3ef", b: "#9a6fd6", G: "#2e1856", W: "#ffffff", P: "#050506" },
  deep: { K: "#0e0620", S: "#6a3fae", H: "#9a6fd6", s: "#2e1856", B: "#f1e9fb", b: "#cdb3ef", G: "#9a6fd6", W: "#ffffff", P: "#050506" },
  lilac: { K: "#160c26", S: "#cdb3ef", H: "#f1e9fb", s: "#9a6fd6", B: "#8a8f98", b: "#3b3f46", G: "#f1e9fb", W: "#ffffff", P: "#050506" },
  graphite: { K: "#050506", S: "#3b3f46", H: "#8a8f98", s: "#17191d", B: "#cdb3ef", b: "#9a6fd6", G: "#d8dbe0", W: "#ffffff", P: "#050506" },
} satisfies Record<string, Pal>;
export type PaletteName = keyof typeof PALETTES;
export const PALETTE_NAMES = Object.keys(PALETTES) as PaletteName[];

const W = Math.max(...MAP.map((r) => r.length));
const H = MAP.length;

export function Snail({ palette = "amethyst", scale = 2, flip = false }: { palette?: PaletteName; scale?: number; flip?: boolean }) {
  const pal: Pal = PALETTES[palette];
  const rects: React.ReactNode[] = [];
  MAP.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = pal[row[x]];
      if (fill) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.04} height={1.04} fill={fill} />);
    }
  });
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={Math.round(W * scale)}
      height={Math.round(H * scale)}
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      {rects}
    </svg>
  );
}

/** Stable palette for a name/address. */
export function paletteFor(seed: string): PaletteName {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  return PALETTE_NAMES[Math.abs(h) % PALETTE_NAMES.length];
}
