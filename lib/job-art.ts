/**
 * Built-in job thumbnails: an illustrated scene per job type, coloured with the
 * brand colour and carrying the brand's real logo (or its initials).
 * Pure function returning an SVG string — no network, no AI, instant.
 */

export type ArtKind =
  | "vehicle" | "billboard" | "signage" | "poster" | "banner" | "bottle" | "shelf"
  | "apparel" | "gazebo" | "cards" | "cooler";

const KIND_BY_CATEGORY: Record<string, ArtKind> = {
  "Vehicle Branding": "vehicle", Billboards: "billboard", Signage: "signage",
  Posters: "poster", Flyers: "poster", Brochures: "poster", Other: "poster",
  Banners: "banner", "Pull-Up Banners": "banner",
  "Bottle Labels": "bottle", Stickers: "bottle", Packaging: "bottle",
  "Shelf Strips": "shelf", Wobblers: "shelf", "Shelf Talkers": "shelf", "Table Talkers": "shelf",
  "T-Shirts": "apparel", Caps: "apparel", "Branded Merchandise": "apparel",
  Gazebos: "gazebo", Flags: "gazebo",
  "Business Cards": "cards",
  "Cooler Box Branding": "cooler", "Deep Freezer Branding": "cooler",
};

const PRIORITY: ArtKind[] = ["vehicle", "billboard", "signage", "gazebo", "cooler", "banner", "shelf", "bottle", "apparel", "cards", "poster"];

/** Picks the most distinctive scene among a request's categories (branding jobs first). */
export function artKindFor(categories?: (string | null)[] | null): ArtKind {
  const kinds = (categories ?? []).map((c) => (c ? KIND_BY_CATEGORY[c] : undefined)).filter(Boolean) as ArtKind[];
  for (const k of PRIORITY) if (kinds.includes(k)) return k;
  return "poster";
}

// ---------------------------------------------------------------- colour helpers
function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return [37, 99, 235];
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const toHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
/** amount > 0 lightens towards white, < 0 darkens towards black */
function shade(hex: string, amount: number) {
  const [r, g, b] = parseHex(hex);
  const t = amount > 0 ? 255 : 0;
  const p = Math.abs(amount);
  return toHex(r + (t - r) * p, g + (t - g) * p, b + (t - b) * p);
}
function mix(a: string, b: string, p: number) {
  const [r1, g1, b1] = parseHex(a), [r2, g2, b2] = parseHex(b);
  return toHex(r1 + (r2 - r1) * p, g1 + (g2 - g1) * p, b1 + (b2 - b1) * p);
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface JobArtOptions {
  kind: ArtKind;
  color?: string | null;
  logoUrl?: string | null;
  brandName?: string | null;
  /** unique per card so gradient ids don't clash when many SVGs share a page */
  uid: string;
}

export function jobArtSvg({ kind, color, logoUrl, brandName, uid }: JobArtOptions): string {
  const c = /^#?[0-9a-f]{3,6}$/i.test(color ?? "") ? (color!.startsWith("#") ? color! : `#${color}`) : "#2563EB";
  const id = uid.replace(/[^a-z0-9]/gi, "");
  const dark = shade(c, -0.62), deep = mix(shade(c, -0.45), "#0F172A", 0.55), light = shade(c, 0.35), pale = shade(c, 0.75);
  const initials = esc((brandName ?? "PF").replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "PF");

  /** brand mark on a white plate (real logo) or initials (no logo) */
  const mark = (x: number, y: number, w: number, h: number, onLight = false) => logoUrl
    ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(8, h / 4)}" fill="#fff" opacity=".96"/>
       <image href="${esc(logoUrl)}" x="${x + w * 0.1}" y="${y + h * 0.14}" width="${w * 0.8}" height="${h * 0.72}" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="${x + w / 2}" y="${y + h / 2}" dy=".35em" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="800"
         font-size="${Math.round(h * 0.62)}" letter-spacing="-1" fill="${onLight ? c : "#fff"}">${initials}</text>`;

  const defs = `<defs>
    <linearGradient id="bg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(c, -0.12)}"/><stop offset=".55" stop-color="${deep}"/><stop offset="1" stop-color="#0B1120"/></linearGradient>
    <linearGradient id="br${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -0.3)}"/></linearGradient>
    <linearGradient id="sh${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="glow${id}" cx=".72" cy=".3" r=".6"><stop offset="0" stop-color="${light}" stop-opacity=".55"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
    <pattern id="dots${id}" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" fill="#fff" opacity=".09"/></pattern>
    <filter id="ds${id}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000" flood-opacity=".35"/></filter>
  </defs>`;
  const backdrop = `<rect width="340" height="230" fill="url(#bg${id})"/><rect width="340" height="230" fill="url(#glow${id})"/>
    <rect width="340" height="230" fill="url(#dots${id})"/>
    <circle cx="300" cy="-10" r="90" fill="${light}" opacity=".12"/><circle cx="40" cy="210" r="70" fill="${c}" opacity=".18"/>`;
  const B = `url(#br${id})`, S = `url(#sh${id})`, F = `filter="url(#ds${id})"`;

  const scenes: Record<ArtKind, string> = {
    vehicle: `
      <rect x="-140" y="156" width="620" height="74" fill="${dark}" opacity=".55"/>
      <g fill="#fff" opacity=".35">${[-3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${i * 64 + 4}" y="170" width="34" height="3" rx="1.5"/>`).join("")}</g>
      <g ${F}>
        <rect x="70" y="46" width="168" height="98" rx="9" fill="${B}"/>
        <path d="M70 118 L238 72 L238 98 L70 144 Z" fill="#fff" opacity=".16"/>
        <rect x="70" y="46" width="168" height="34" rx="9" fill="${S}"/>
        ${mark(104, 70, 100, 46)}
        <path d="M242 144 V84 q0-10 10-10 h30 q9 0 15 8 l18 25 q5 7 5 15 V144 Z" fill="#F1F5F9"/>
        <path d="M262 82 h20 q5 0 8 4 l13 19 h-41 Z" fill="${shade(c, -0.55)}" opacity=".9"/>
        <rect x="242" y="118" width="70" height="8" fill="${c}"/>
        <rect x="66" y="138" width="250" height="10" rx="3" fill="#1F2937"/>
        ${[104, 200, 282].map((x) => `<circle cx="${x}" cy="150" r="17" fill="#111827"/><circle cx="${x}" cy="150" r="7" fill="#9CA3AF"/>`).join("")}
      </g>`,
    billboard: `
      <path d="M-140 172 Q60 150 170 168 T480 160 V230 H-140 Z" fill="${dark}" opacity=".7"/>
      <rect x="156" y="118" width="9" height="70" fill="#334155"/><rect x="236" y="118" width="9" height="70" fill="#334155"/>
      <g ${F}>
        <rect x="88" y="24" width="226" height="102" rx="4" fill="#1E293B"/>
        <rect x="95" y="31" width="212" height="88" rx="2" fill="${B}"/>
        <path d="M95 31 h120 l-60 88 h-60 Z" fill="#fff" opacity=".12"/>
        ${mark(140, 50, 122, 50)}
        <rect x="95" y="126" width="212" height="5" fill="#475569"/>
        ${[120, 200, 280].map((x) => `<path d="M${x} 24 v-8 h10 v8" fill="none" stroke="#94A3B8" stroke-width="2"/><path d="M${x + 5} 20 l-14 26 h28 Z" fill="#FDE68A" opacity=".12"/>`).join("")}
      </g>`,
    signage: `
      <rect x="-140" y="168" width="620" height="62" fill="${dark}" opacity=".6"/>
      <g ${F}>
        <rect x="74" y="40" width="240" height="132" rx="4" fill="#E2E8F0"/>
        <rect x="66" y="34" width="256" height="44" rx="6" fill="${B}"/>
        <rect x="66" y="34" width="256" height="16" rx="6" fill="${S}"/>
        ${mark(140, 40, 108, 32)}
        <path d="M74 84 h240 v14 h-240 Z" fill="${pale}"/>
        ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d="M${74 + i * 30} 84 h15 v14 q-7.5 6 -15 0 Z" fill="${c}"/>`).join("")}
        <rect x="92" y="108" width="74" height="56" rx="3" fill="${shade(c, -0.6)}" opacity=".85"/>
        <rect x="222" y="108" width="74" height="56" rx="3" fill="${shade(c, -0.6)}" opacity=".85"/>
        <path d="M92 108 l40 0 l-40 40 Z" fill="#fff" opacity=".12"/><path d="M222 108 l40 0 l-40 40 Z" fill="#fff" opacity=".12"/>
        <rect x="176" y="112" width="36" height="60" rx="2" fill="#475569"/><circle cx="205" cy="144" r="2.5" fill="#CBD5E1"/>
      </g>`,
    poster: `
      <g ${F}>
        <rect x="118" y="34" width="112" height="150" rx="6" fill="${pale}" transform="rotate(-10 174 109)"/>
        <rect x="160" y="28" width="112" height="150" rx="6" fill="#F8FAFC" transform="rotate(8 216 103)"/>
        <g transform="rotate(-2 200 108)">
          <rect x="142" y="26" width="118" height="158" rx="6" fill="${B}"/>
          <circle cx="232" cy="58" r="34" fill="#fff" opacity=".18"/>
          <path d="M142 150 Q200 120 260 140 V178 q0 6 -6 6 H148 q-6 0 -6 -6 Z" fill="#fff" opacity=".14"/>
          ${mark(158, 44, 86, 40)}
          <rect x="158" y="98" width="86" height="8" rx="4" fill="#fff" opacity=".85"/>
          <rect x="158" y="112" width="62" height="6" rx="3" fill="#fff" opacity=".55"/>
        </g>
      </g>`,
    banner: `
      <rect x="-140" y="182" width="620" height="48" fill="${dark}" opacity=".5"/>
      <g ${F}>
        <rect x="236" y="40" width="58" height="140" rx="3" fill="${pale}" opacity=".9"/>
        <rect x="150" y="16" width="82" height="164" rx="3" fill="${B}"/>
        <rect x="150" y="16" width="82" height="40" fill="${S}"/>
        ${mark(160, 30, 62, 34)}
        <rect x="160" y="78" width="62" height="7" rx="3.5" fill="#fff" opacity=".85"/>
        <rect x="160" y="91" width="44" height="5" rx="2.5" fill="#fff" opacity=".55"/>
        <path d="M150 132 Q191 112 232 128 V180 H150 Z" fill="#fff" opacity=".14"/>
        <rect x="140" y="178" width="102" height="10" rx="5" fill="#334155"/>
        <rect x="230" y="178" width="72" height="8" rx="4" fill="#475569"/>
      </g>`,
    bottle: `
      <g ${F}>
        ${[[118, 0.82], [252, 0.82]].map(([x, s]) => `<g transform="translate(${x} 30) scale(${s}) translate(-34 0)"><path d="M26 0 h16 v22 q20 14 20 40 V168 q0 10 -10 10 H16 q-10 0 -10 -10 V62 q0 -26 20 -40 Z" fill="#E0F2FE" opacity=".55"/><rect x="6" y="86" width="56" height="44" fill="${pale}"/></g>`).join("")}
        <g transform="translate(152 14)">
          <rect x="24" y="0" width="28" height="12" rx="3" fill="${shade(c, -0.35)}"/>
          <path d="M28 12 h20 v22 q26 16 26 46 V188 q0 12 -12 12 H14 q-12 0 -12 -12 V80 q0 -30 26 -46 Z" fill="#DBEAFE" opacity=".8"/>
          <path d="M14 70 q0 -20 18 -32 v150 h-18 Z" fill="#fff" opacity=".35"/>
          <rect x="2" y="98" width="72" height="60" fill="${B}"/>
          ${mark(8, 108, 60, 40)}
        </g>
      </g>`,
    shelf: `
      <g ${F}>
        <rect x="60" y="30" width="268" height="160" rx="4" fill="#1E293B" opacity=".55"/>
        ${[0, 1].map((r) => `
          ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${72 + i * 36}" y="${46 + r * 72}" width="28" height="${44 - (i % 3) * 6}" transform="translate(0 ${(i % 3) * 6})" rx="3" fill="${i % 2 ? pale : light}" opacity=".9"/>`).join("")}
          <rect x="60" y="${92 + r * 72}" width="268" height="16" fill="${B}"/>
          <rect x="60" y="${92 + r * 72}" width="268" height="5" fill="#fff" opacity=".25"/>`).join("")}
        <line x1="236" y1="100" x2="236" y2="120" stroke="#E2E8F0" stroke-width="3"/>
        <circle cx="236" cy="140" r="34" fill="${B}" stroke="#fff" stroke-width="3"/>
        ${mark(212, 126, 48, 28)}
        <rect x="98" y="112" width="70" height="34" rx="4" fill="#F8FAFC" transform="rotate(-6 133 129)"/>
        <rect x="106" y="120" width="54" height="7" rx="3" fill="${c}" transform="rotate(-6 133 129)"/>
      </g>`,
    apparel: `
      <g ${F}>
        <path d="M150 28 q30 18 60 0 l52 22 l-18 40 l-22 -8 v104 q0 6 -6 6 h-72 q-6 0 -6 -6 v-104 l-22 8 l-18 -40 Z" fill="${B}"/>
        <path d="M150 28 q30 18 60 0 q-8 16 -30 16 q-22 0 -30 -16 Z" fill="${shade(c, -0.35)}"/>
        <path d="M144 82 v108 h36 Q150 150 168 82 Z" fill="#fff" opacity=".1"/>
        ${mark(156, 76, 48, 34)}
        <g transform="translate(250 120)">
          <path d="M0 30 q0 -30 34 -30 q34 0 34 30 Z" fill="${pale}"/><path d="M60 26 q24 0 30 8 q-16 6 -32 2 Z" fill="${shade(c, -0.25)}"/>
          <circle cx="34" cy="2" r="3" fill="${c}"/>
        </g>
      </g>`,
    gazebo: `
      <path d="M-140 180 Q120 160 480 178 V230 H-140 Z" fill="${dark}" opacity=".7"/>
      <g ${F}>
        <path d="M110 70 L200 28 L290 70 Z" fill="${B}"/>
        <path d="M110 70 L200 28 L200 70 Z" fill="#fff" opacity=".12"/>
        <path d="M110 70 h180 v18 ${Array.from({ length: 6 }, (_, i) => `q-15 12 -30 0`).join(" ")} Z" fill="${c}"/>
        ${mark(160, 70, 80, 18)}
        <rect x="116" y="86" width="5" height="96" fill="#CBD5E1"/><rect x="279" y="86" width="5" height="96" fill="#CBD5E1"/>
        <rect x="56" y="40" width="4" height="146" fill="#CBD5E1"/>
        <path d="M60 42 q34 6 36 40 q4 40 -8 70 q-14 -40 -28 -60 Z" fill="${light}"/>
      </g>`,
    cards: `
      <g ${F}>
        <rect x="112" y="64" width="150" height="90" rx="7" fill="#F8FAFC" transform="rotate(-12 187 109)"/>
        <g transform="rotate(6 205 104)">
          <rect x="128" y="56" width="154" height="94" rx="7" fill="${B}"/>
          <circle cx="262" cy="70" r="40" fill="#fff" opacity=".14"/>
          ${mark(142, 70, 70, 34)}
          <rect x="142" y="116" width="76" height="6" rx="3" fill="#fff" opacity=".85"/>
          <rect x="142" y="128" width="52" height="5" rx="2.5" fill="#fff" opacity=".55"/>
        </g>
      </g>`,
    cooler: `
      <rect x="-140" y="176" width="620" height="54" fill="${dark}" opacity=".55"/>
      <g ${F}>
        <rect x="118" y="70" width="176" height="112" rx="12" fill="${B}"/>
        <rect x="112" y="52" width="188" height="28" rx="10" fill="${shade(c, -0.25)}"/>
        <rect x="112" y="52" width="188" height="10" rx="6" fill="#fff" opacity=".2"/>
        <rect x="186" y="44" width="40" height="10" rx="4" fill="#E2E8F0"/>
        ${mark(156, 96, 100, 50)}
        <path d="M118 150 Q206 124 294 146 V170 q0 12 -12 12 H130 q-12 0 -12 -12 Z" fill="#fff" opacity=".14"/>
      </g>`,
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 230" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" role="img" aria-hidden="true">${defs}${backdrop}<g transform="translate(92 0) scale(.72)">${scenes[kind]}</g></svg>`;
}
