/**
 * The skills garden: a hand-drawn, stop-motion 3D scene on a plain 2D canvas (no WebGL, no library).
 *
 * - Each open role is a bed of soil on a round plot.
 * - Each person in play is a plant in that bed, grown as far as their stage: a seed when shortlisted,
 *   watered when they apply, a sprout in screening, growing while interviewing, budding at offer,
 *   in bloom once hired.
 * - Their skills are its leaves: solid when backed, veined when shown, pale when only stated.
 * - Roots under the soil join people who share a skill, so the plot reads as one network.
 *
 * It is drawn at 10 frames a second with a slight "boil" on every line, like a stop-motion set,
 * and the camera turns in steps. Reduced motion stops the boil and the turning.
 */

export type GardenStage =
  "shortlisted" | "contacted" | "applied" | "screening" | "interviewing" | "offer" | "hired";
export type GardenLevel = "stated" | "shown" | "backed";

export interface GardenData {
  roles: { id: string; title: string; wanted: string[] }[];
  people: {
    userId: string;
    name: string;
    initials: string;
    stage: GardenStage;
    roles: { id: string }[];
    skills: { key: string; label: string; level: GardenLevel; wanted: boolean }[];
    gaps: string[];
  }[];
}

export type GardenPick = { kind: "person"; id: string } | { kind: "role"; id: string } | null;

export interface GardenOptions {
  onPick?: (pick: GardenPick) => void;
  onHover?: (label: string | null) => void;
  reducedMotion?: boolean;
}

export interface Garden {
  pick(p: GardenPick): void;
  /** Light up everyone with this skill key, or clear with null. */
  highlightSkill(key: string | null): void;
  /** Turn the camera one step; used by the keyboard buttons. */
  turn(steps: number): void;
  zoom(by: number): void;
  destroy(): void;
}

/** Growth for each stage, 0 (seed) to 5 (in bloom). */
export const GROWTH: Record<GardenStage, number> = {
  shortlisted: 0,
  contacted: 0,
  applied: 1,
  screening: 2,
  interviewing: 3,
  offer: 4,
  hired: 5,
};
export const GROWTH_LABEL = ["Seed", "Watered", "Sprout", "Growing", "Budding", "In bloom"];

const FPS = 10;
const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

type V3 = { x: number; y: number; z: number };
type P2 = { x: number; y: number; s: number; z: number };

interface Plant {
  id: string;
  name: string;
  initials: string;
  growth: number;
  base: V3;
  bed: string;
  skills: GardenData["people"][number]["skills"];
  gaps: string[];
  seed: number;
  /** Shown growth, stepped toward the target each frame. */
  shown: number;
}

interface Bed {
  id: string;
  title: string;
  c: V3;
  r: number;
}

interface Root {
  a: Plant;
  b: Plant;
  key: string;
  wanted: boolean;
  mid: V3;
}

interface Palette {
  surface: string;
  sunk: string;
  raised: string;
  ink: string;
  muted: string;
  line: string;
  fern: string;
  fernSoft: string;
  sage: string;
  ochre: string;
  terracotta: string;
  bark: string;
  soil: string;
  soilDark: string;
  sans: string;
  serif: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** A small repeatable wobble: the same frame and seed always shake the same way. */
const wob = (seed: number, frame: number, amp: number) =>
  (Math.sin(seed * 9301 + (frame % 3) * 49297) * 0.5 + Math.sin(seed * 233 + (frame % 3) * 7)) *
  amp *
  0.5;

function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const scheme = css.colorScheme.includes("dark") ? 1 : 0;
  const v = (name: string, fallback: string) => {
    const raw = css.getPropertyValue(name).trim() || fallback;
    // Tokens written as light-dark(a, b) can't be used by canvas directly: pick the one in use.
    const m = /^light-dark\((.+),(.+)\)$/.exec(raw);
    return m ? (m[scheme + 1] ?? fallback).trim() : raw;
  };
  const dark = scheme === 1 || v("--surface", "#F7F5F0").toLowerCase() === "#1c1a16";
  return {
    surface: v("--surface", "#F7F5F0"),
    sunk: v("--surface-sunk", "#EFEBE3"),
    raised: v("--surface-raised", "#FFFEFB"),
    ink: v("--ink", "#1E1B17"),
    muted: v("--ink-muted", "#6B6255"),
    line: v("--line", "#E5DFD3"),
    fern: v("--fern", "#2E5C3D"),
    fernSoft: v("--fern-soft", "#E3EBDD"),
    sage: v("--sage", "#7C8C6B"),
    ochre: v("--ochre", "#C9962E"),
    terracotta: v("--terracotta", "#A44A2F"),
    bark: v("--bark", "#3B2F25"),
    soil: dark ? "#3a2e22" : "#b89a76",
    soilDark: dark ? "#2a2119" : "#8f7353",
    sans: `${css.fontFamily || "Inter"}, system-ui, sans-serif`,
    serif: `${v("--font-serif", "Newsreader")}, Georgia, serif`,
  };
}

/** Lay roles out as beds on a round plot and people as plants on a sunflower spiral in each bed. */
function layout(data: GardenData) {
  const beds: Bed[] = [];
  const plants: Plant[] = [];
  const byRole = new Map<string, GardenData["people"]>();
  for (const r of data.roles) byRole.set(r.id, []);
  for (const p of data.people) {
    const home = p.roles.find((r) => byRole.has(r.id));
    if (home) byRole.get(home.id)!.push(p);
  }
  const roles = data.roles;
  const n = roles.length;
  const sizes = roles.map((r) => 34 + Math.sqrt(byRole.get(r.id)!.length) * 26);
  const ring = n <= 1 ? 0 : Math.max(...sizes) * 1.25 + (n * Math.max(...sizes)) / Math.PI / 1.6;
  roles.forEach((r, i) => {
    const a = (i / Math.max(1, n)) * TAU - Math.PI / 2;
    const bed: Bed = {
      id: r.id,
      title: r.title,
      c: { x: Math.cos(a) * ring, y: 0, z: Math.sin(a) * ring },
      r: sizes[i] ?? 40,
    };
    beds.push(bed);
    const people = byRole.get(r.id)!;
    people.forEach((p, j) => {
      const d = people.length === 1 ? 0 : Math.sqrt((j + 0.6) / people.length) * (bed.r - 14);
      const t = j * GOLDEN + hash(r.id) * TAU;
      plants.push({
        id: p.userId,
        name: p.name,
        initials: p.initials,
        growth: GROWTH[p.stage],
        base: { x: bed.c.x + Math.cos(t) * d, y: 0, z: bed.c.z + Math.sin(t) * d },
        bed: r.id,
        skills: p.skills,
        gaps: p.gaps,
        seed: hash(p.userId),
        shown: 0,
      });
    });
  });
  // Roots: for each shared skill, join its people in a chain (nearest next), so the network stays
  // readable however many people share it.
  const roots: Root[] = [];
  const bySkill = new Map<string, { wanted: boolean; plants: Plant[] }>();
  for (const p of plants)
    for (const s of p.skills) {
      const e = bySkill.get(s.key) ?? { wanted: false, plants: [] };
      e.wanted ||= s.wanted;
      e.plants.push(p);
      bySkill.set(s.key, e);
    }
  for (const [key, e] of bySkill) {
    if (e.plants.length < 2) continue;
    const left = [...e.plants];
    let cur = left.shift()!;
    while (left.length) {
      let best = 0;
      let bd = Infinity;
      left.forEach((p, i) => {
        const d = (p.base.x - cur.base.x) ** 2 + (p.base.z - cur.base.z) ** 2;
        if (d < bd) [bd, best] = [d, i];
      });
      const next = left.splice(best, 1)[0]!;
      const depth = 18 + hash(key + cur.id) * 40;
      roots.push({
        a: cur,
        b: next,
        key,
        wanted: e.wanted,
        mid: {
          x: (cur.base.x + next.base.x) / 2,
          y: -depth,
          z: (cur.base.z + next.base.z) / 2,
        },
      });
      cur = next;
    }
  }
  const extent = Math.max(80, ring + Math.max(40, ...sizes) + 30);
  return { beds, plants, roots, extent };
}

export function createGarden(
  canvas: HTMLCanvasElement,
  data: GardenData,
  opts: GardenOptions = {},
): Garden {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d canvas");
  const g = ctx;
  const { beds, plants, roots, extent } = layout(data);
  const still = !!opts.reducedMotion;
  let pal = readPalette(canvas);

  // Camera, in steps.
  const cam = {
    yaw: -0.6,
    pitch: 0.62,
    dist: extent * 3.3,
    target: { x: 0, y: 18, z: 0 } as V3,
  };
  const goal = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: { ...cam.target } };
  let picked: GardenPick = null;
  let skill: string | null = null;
  let hover: string | null = null;
  let frame = 0;
  let idle = 0;
  let water: { x: number; y: number; z: number; v: number }[] = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let ready = false;

  // Paper grain, three frames that cycle like film.
  const grain = [0, 1, 2].map((k) => {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const x = c.getContext("2d")!;
    const img = x.createImageData(96, 96);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = hash(`${k}:${i}`) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
      img.data[i + 3] = 14;
    }
    x.putImageData(img, 0, 0);
    return g.createPattern(c, "repeat");
  });

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    pal = readPalette(canvas);
    // Setting the size clears the canvas; put the frame straight back.
    if (ready) draw();
  }

  function project(p: V3): P2 {
    const x0 = p.x - cam.target.x;
    const y0 = p.y - cam.target.y;
    const z0 = p.z - cam.target.z;
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const x1 = x0 * cy - z0 * sy;
    const z1 = x0 * sy + z0 * cy;
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const y2 = y0 * cp - z1 * sp;
    const z2 = y0 * sp + z1 * cp + cam.dist;
    const f = (Math.min(width, height * 1.4) * 1.5) / Math.max(1, z2);
    return { x: width / 2 + x1 * f, y: height * 0.56 - y2 * f, s: f, z: z2 };
  }

  const isPlant = (id: string) => picked?.kind === "person" && picked.id === id;
  const inFocus = (p: Plant) => {
    if (skill) return p.skills.some((s) => s.key === skill);
    if (!picked) return true;
    if (picked.kind === "person") return picked.id === p.id;
    return p.bed === picked.id;
  };

  // ---- drawing helpers, every line with a small hand-made wobble -------------------------------

  function ring(c: V3, r: number, seed: number, segments = 28) {
    g.beginPath();
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * TAU;
      const rr = r + (still ? 0 : wob(seed + (i % segments), frame, r * 0.025));
      const q = project({ x: c.x + Math.cos(a) * rr, y: c.y, z: c.z + Math.sin(a) * rr });
      if (i) g.lineTo(q.x, q.y);
      else g.moveTo(q.x, q.y);
    }
    g.closePath();
  }

  function leaf(
    from: P2,
    to: P2,
    width: number,
    fill: string,
    stroke: string,
    style: "solid" | "veined" | "pale" | "missing",
    seed: number,
  ) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const w = width + (still ? 0 : wob(seed, frame, width * 0.12));
    const m1 = { x: from.x + dx * 0.45 + nx * w, y: from.y + dy * 0.45 + ny * w };
    const m2 = { x: from.x + dx * 0.45 - nx * w, y: from.y + dy * 0.45 - ny * w };
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.quadraticCurveTo(m1.x, m1.y, to.x, to.y);
    g.quadraticCurveTo(m2.x, m2.y, from.x, from.y);
    g.closePath();
    if (style === "missing") {
      g.setLineDash([3, 3]);
      g.strokeStyle = pal.terracotta;
      g.lineWidth = 1.4;
      g.stroke();
      g.setLineDash([]);
      return;
    }
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = 1.2;
    g.stroke();
    if (style !== "pale") {
      g.beginPath();
      g.moveTo(from.x, from.y);
      g.lineTo(from.x + dx * 0.85, from.y + dy * 0.85);
      g.strokeStyle = style === "solid" ? pal.fernSoft : pal.fern;
      g.lineWidth = 0.9;
      g.stroke();
    }
  }

  const leafColors = (level: GardenLevel): [string, string, "solid" | "veined" | "pale"] =>
    level === "backed"
      ? [pal.fern, pal.ink, "solid"]
      : level === "shown"
        ? [pal.sage, pal.ink, "veined"]
        : [pal.fernSoft, pal.sage, "pale"];

  /** Where the stem top is for a growth value; also the plant's pick point. */
  const stemHeight = (shown: number, focus: boolean) =>
    shown < 1 ? 0 : (12 + shown * 11) * (focus ? 1.9 : 1.3);

  function drawPlant(p: Plant, alpha: number, focus: boolean) {
    g.globalAlpha = alpha;
    const sway = still ? 0 : wob(p.seed, frame, 1.6);
    const h = stemHeight(p.shown, focus);
    const base = project(p.base);
    const s = base.s;
    // Shadow and mound.
    g.fillStyle = pal.soilDark;
    g.beginPath();
    g.ellipse(base.x, base.y, 7 * s, 3.2 * s, 0, 0, TAU);
    g.fill();
    if (p.shown < 1) {
      // A seed resting in its hole.
      const seedTip = project({ x: p.base.x + 3, y: 2.4, z: p.base.z + 1 });
      g.fillStyle = pal.bark;
      g.beginPath();
      g.ellipse(base.x, base.y - 1.6 * s, 3.4 * s, 2 * s, -0.4 + sway * 0.05, 0, TAU);
      g.fill();
      g.strokeStyle = pal.ochre;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(base.x - 1.5 * s, base.y - 1.8 * s);
      g.lineTo(seedTip.x, seedTip.y);
      g.stroke();
      g.globalAlpha = 1;
      return;
    }
    // Stem: three stepped segments that lean a little each frame.
    const pts: P2[] = [];
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      pts.push(
        project({
          x: p.base.x + sway * t * t * 2 + Math.cos(p.seed * TAU) * t * 2,
          y: h * t,
          z: p.base.z + Math.sin(p.seed * TAU) * t * 2,
        }),
      );
    }
    g.strokeStyle = pal.fern;
    g.lineWidth = Math.max(1.4, 1.1 * s * (focus ? 1.6 : 1.2));
    g.lineCap = "round";
    g.beginPath();
    pts.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.stroke();

    // Leaves: one per skill in focus; a few, by growth, otherwise.
    const all = focus
      ? [
          ...p.skills.map((k) => ({ label: k.label, level: k.level as GardenLevel | "missing" })),
          ...p.gaps.map((label) => ({ label, level: "missing" as const })),
        ]
      : p.skills.slice(0, Math.min(p.skills.length, Math.round(p.shown * 1.6))).map((k) => ({
          label: k.label,
          level: k.level as GardenLevel | "missing",
        }));
    const unfurled = focus ? Math.min(all.length, Math.floor((p.shown - 1) * 3 + 2)) : all.length;
    const labels: { x: number; y: number; text: string; level: string; side: number }[] = [];
    const leaves = all.slice(0, unfurled).map((k, i) => {
      const t = all.length === 1 ? 0.6 : 0.25 + (i / Math.max(1, all.length - 1)) * 0.65;
      const a = i * GOLDEN * 1.7 + p.seed * TAU;
      const len = (focus ? 30 : 13 + p.shown * 2.3) * (1 - t * 0.35);
      const y = h * t;
      const from = { x: p.base.x + sway * t * t * 2, y, z: p.base.z };
      const to = {
        x: from.x + Math.cos(a) * len,
        y: y + len * 0.45,
        z: from.z + Math.sin(a) * len,
      };
      return { k, i, from: project(from), to: project(to), depth: project(to).z };
    });
    leaves.sort((a, b) => b.depth - a.depth);
    for (const l of leaves) {
      const [fill, stroke, style] =
        l.k.level === "missing"
          ? [pal.terracotta, pal.terracotta, "missing" as const]
          : leafColors(l.k.level);
      leaf(l.from, l.to, (focus ? 7 : 4.4) * l.from.s, fill, stroke, style, p.seed + l.i);
      if (focus)
        labels.push({
          x: l.to.x,
          y: l.to.y,
          text: l.k.label,
          level: l.k.level,
          side: l.to.x >= l.from.x ? 1 : -1,
        });
    }
    // Bud or bloom at the top.
    const top = pts[3]!;
    if (p.growth >= 4 && p.shown >= 3) {
      const r = (p.growth >= 5 ? 4.2 : 2.4) * s * (focus ? 1.4 : 1);
      if (p.growth >= 5) {
        g.fillStyle = pal.ochre;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + p.seed + (still ? 0 : (frame % 2) * 0.08);
          g.beginPath();
          g.ellipse(
            top.x + Math.cos(a) * r,
            top.y + Math.sin(a) * r * 0.7,
            r * 0.75,
            r * 0.45,
            a,
            0,
            TAU,
          );
          g.fill();
        }
      }
      g.fillStyle = p.growth >= 5 ? pal.bark : pal.terracotta;
      g.beginPath();
      g.arc(top.x, top.y, r * (p.growth >= 5 ? 0.55 : 0.8), 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    if (focus) {
      // Leaf labels, pushed apart so they don't sit on each other.
      labels.sort((a, b) => a.y - b.y);
      const used: { y: number; side: number }[] = [];
      g.font = `600 12px ${pal.sans}`;
      for (const l of labels) {
        let y = l.y;
        for (const u of used) if (u.side === l.side && Math.abs(u.y - y) < 15) y = u.y + 15;
        used.push({ y, side: l.side });
        const x = l.x + l.side * 10;
        g.strokeStyle = pal.line;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(l.x, l.y);
        g.lineTo(x, y);
        g.stroke();
        const text = l.level === "missing" ? `${l.text} · not yet` : l.text;
        const w = g.measureText(text).width + 10;
        const bx = l.side > 0 ? x : x - w;
        g.fillStyle = l.level === "missing" ? pal.surface : pal.raised;
        g.strokeStyle = l.level === "missing" ? pal.terracotta : pal.line;
        g.beginPath();
        g.roundRect(bx, y - 9, w, 18, 6);
        g.fill();
        g.stroke();
        g.fillStyle = l.level === "missing" ? pal.terracotta : pal.ink;
        g.textBaseline = "middle";
        g.fillText(text, bx + 5, y + 0.5);
      }
    }
  }

  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Gate weave: the whole frame shifts a hair, like film through a camera.
    if (!still) g.translate(wob(0.3, frame, 0.6), wob(0.7, frame, 0.6));
    // Backdrop: a paper sky over the plot.
    const sky = g.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, pal.raised);
    sky.addColorStop(1, pal.sunk);
    g.fillStyle = sky;
    g.fillRect(0, 0, width, height);

    // Roots first, faint, under the soil.
    const lit = (r: Root) =>
      skill
        ? r.key === skill
        : picked?.kind === "person"
          ? r.a.id === picked.id || r.b.id === picked.id
          : picked?.kind === "role"
            ? r.a.bed === picked.id && r.b.bed === picked.id
            : false;
    const drawRoot = (r: Root, on: boolean) => {
      const a = project({ ...r.a.base, y: -3 });
      const b = project({ ...r.b.base, y: -3 });
      const m = project({
        x: r.mid.x + (still ? 0 : wob(r.a.seed, frame, 1.5)),
        y: r.mid.y,
        z: r.mid.z,
      });
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.quadraticCurveTo(2 * m.x - (a.x + b.x) / 2, 2 * m.y - (a.y + b.y) / 2, b.x, b.y);
      g.strokeStyle = on ? pal.fern : r.wanted ? pal.sage : pal.line;
      g.lineWidth = on ? 1.8 : 1;
      g.stroke();
    };
    g.globalAlpha = 0.6;
    for (const r of roots) drawRoot(r, false);
    g.globalAlpha = 1;

    // The plot: a round of soil, see-through enough to show roots.
    const plot = { x: 0, y: 0, z: 0 };
    g.globalAlpha = 0.82;
    ring(plot, extent, 1, 40);
    g.fillStyle = pal.soil;
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = pal.soilDark;
    g.lineWidth = 2;
    g.stroke();

    // Lit roots draw over the soil, like an X-ray of the network.
    if (picked || skill) {
      g.globalAlpha = 0.9;
      for (const r of roots) if (lit(r)) drawRoot(r, true);
      g.globalAlpha = 1;
    }

    // Beds.
    for (const b of beds) {
      const on = picked?.kind === "role" && picked.id === b.id;
      ring(b.c, b.r, hash(b.id) * 100, 26);
      g.fillStyle = pal.soilDark;
      g.globalAlpha = 0.55;
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = on ? pal.fern : pal.bark;
      g.lineWidth = on ? 2.4 : 1.1;
      g.setLineDash(on ? [] : [4, 4]);
      g.stroke();
      g.setLineDash([]);
    }

    // Water drops for a plant that was just picked.
    if (water.length) {
      g.fillStyle = pal.fern;
      for (const d of water) {
        const q = project(d);
        g.beginPath();
        g.ellipse(q.x, q.y, 1.6 * q.s, 2.6 * q.s, 0, 0, TAU);
        g.globalAlpha = 0.7;
        g.fill();
      }
      g.globalAlpha = 1;
    }

    // Plants, far to near.
    const order = plants
      .map((p) => ({ p, z: project(p.base).z }))
      .sort((a, b) => b.z - a.z)
      .map((x) => x.p);
    const focused = picked?.kind === "person" ? plants.find((p) => p.id === picked!.id) : undefined;
    for (const p of order) {
      if (p === focused) continue;
      drawPlant(p, inFocus(p) ? 1 : 0.22, false);
    }
    if (focused) drawPlant(focused, 1, true);

    // Bed signs.
    g.textBaseline = "middle";
    for (const b of beds) {
      const q = project({ x: b.c.x, y: 0, z: b.c.z + b.r + 8 });
      const dim = (picked && !(picked.kind === "role" && picked.id === b.id)) || skill;
      g.globalAlpha = dim ? 0.45 : 1;
      g.font = `600 ${String(Math.round(Math.max(12, Math.min(16, q.s * 9))))}px ${pal.serif}`;
      const w = g.measureText(b.title).width + 16;
      g.fillStyle = pal.raised;
      g.strokeStyle = pal.bark;
      g.lineWidth = 1.2;
      g.beginPath();
      g.roundRect(q.x - w / 2 + (still ? 0 : wob(hash(b.id), frame, 0.8)), q.y - 11, w, 22, 4);
      g.fill();
      g.stroke();
      g.fillStyle = pal.ink;
      g.textAlign = "center";
      g.fillText(b.title, q.x, q.y + 1);
      g.textAlign = "start";
      g.globalAlpha = 1;
    }

    // Name tags for the hovered or focused plant.
    const tag = focused ?? plants.find((p) => p.id === hover);
    if (tag) {
      // Under the plant when it's open (its leaves carry labels up top), over it on hover.
      const top =
        tag === focused
          ? { ...project(tag.base), y: project(tag.base).y + 44 }
          : project({ x: tag.base.x, y: stemHeight(tag.shown, false) + 10, z: tag.base.z });
      g.font = `600 13px ${pal.sans}`;
      const text = `${tag.name} · ${GROWTH_LABEL[tag.growth] ?? ""}`;
      const w = g.measureText(text).width + 14;
      g.fillStyle = pal.ink;
      g.beginPath();
      g.roundRect(top.x - w / 2, top.y - 28, w, 22, 11);
      g.fill();
      g.fillStyle = pal.surface;
      g.textAlign = "center";
      g.fillText(text, top.x, top.y - 16.5);
      g.textAlign = "start";
    }

    if (!still) {
      const pat = grain[frame % 3];
      if (pat) {
        g.fillStyle = pat;
        g.fillRect(0, 0, width, height);
      }
    }
  }

  // ---- the stop-motion clock --------------------------------------------------------------------

  /** Move a value one stop-motion step toward its goal. */
  const step = (v: number, to: number, k = 0.34) =>
    Math.abs(to - v) < 0.002 ? to : v + (to - v) * k;

  function tick() {
    frame += 1;
    idle += 1;
    if (!still && !picked && idle > FPS * 4) goal.yaw += 0.045;
    cam.yaw = step(cam.yaw, goal.yaw);
    cam.pitch = step(cam.pitch, goal.pitch);
    cam.dist = step(cam.dist, goal.dist);
    cam.target.x = step(cam.target.x, goal.target.x);
    cam.target.y = step(cam.target.y, goal.target.y);
    cam.target.z = step(cam.target.z, goal.target.z);
    for (const p of plants) {
      // A picked plant grows enough stem to hold every leaf, whatever its stage.
      const want = isPlant(p.id) ? Math.max(p.growth, 3) : p.growth;
      // Grow one notch a frame, the way a time-lapse jumps.
      if (p.shown < want) p.shown = Math.min(want, p.shown + (still ? 9 : 0.5));
      else if (p.shown > want) p.shown = Math.max(want, p.shown - (still ? 9 : 0.7));
    }
    water = water.map((d) => ({ ...d, y: d.y - d.v, v: d.v + 1.2 })).filter((d) => d.y > 0);
    draw();
  }

  const timer = window.setInterval(() => {
    if (document.hidden || !visible) return;
    tick();
  }, 1000 / FPS);

  let visible = true;
  const io =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((e) => {
          visible = e.some((x) => x.isIntersecting);
        });
  io?.observe(canvas);
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => resize());
  ro?.observe(canvas);
  resize();
  // Plants start at their stage, so the first frame isn't empty.
  for (const p of plants) p.shown = p.growth;
  ready = true;
  draw();

  // ---- picking and pointer ------------------------------------------------------------------------

  function hit(x: number, y: number): GardenPick {
    let best: GardenPick = null;
    let bd = 24 * 24;
    for (const p of plants) {
      const top = project({
        x: p.base.x,
        y: stemHeight(p.shown, isPlant(p.id)) * 0.6,
        z: p.base.z,
      });
      const base = project(p.base);
      for (const q of [top, base]) {
        const d = (q.x - x) ** 2 + (q.y - y) ** 2;
        if (d < bd) [bd, best] = [d, { kind: "person", id: p.id }];
      }
    }
    if (best) return best;
    for (const b of beds) {
      const c = project(b.c);
      const e = project({ x: b.c.x + b.r, y: 0, z: b.c.z });
      const r = Math.hypot(e.x - c.x, e.y - c.y);
      if (((x - c.x) / r) ** 2 + ((y - c.y) / (r * Math.sin(cam.pitch) + 1)) ** 2 < 1)
        return { kind: "role", id: b.id };
    }
    return null;
  }

  function setPick(p: GardenPick, tell: boolean) {
    picked = p;
    idle = 0;
    if (p?.kind === "person") {
      const plant = plants.find((x) => x.id === p.id);
      if (plant) {
        goal.target = { x: plant.base.x, y: 40, z: plant.base.z };
        goal.dist = 420;
        water = still
          ? []
          : Array.from({ length: 7 }, (_, i) => ({
              x: plant.base.x + Math.cos(i * 2.4) * 6,
              y: 70 + i * 9,
              z: plant.base.z + Math.sin(i * 2.4) * 6,
              v: 2,
            }));
      }
    } else if (p?.kind === "role") {
      const bed = beds.find((b) => b.id === p.id);
      if (bed) {
        goal.target = { x: bed.c.x, y: 10, z: bed.c.z };
        goal.dist = Math.max(260, bed.r * 6.2);
      }
    } else {
      goal.target = { x: 0, y: 18, z: 0 };
      goal.dist = extent * 3.3;
    }
    if (still) Object.assign(cam, { ...goal, target: { ...goal.target } });
    if (tell) opts.onPick?.(p);
  }

  let drag: { x: number; y: number; moved: number; id: number } | null = null;
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      goal.yaw += dx * 0.008;
      goal.pitch = Math.min(1.2, Math.max(0.22, goal.pitch + dy * 0.005));
      idle = 0;
      return;
    }
    const h = hit(e.clientX - r.left, e.clientY - r.top);
    const next = h?.kind === "person" ? h.id : null;
    canvas.style.cursor = h ? "pointer" : "grab";
    if (next !== hover) {
      hover = next;
      const p = plants.find((x) => x.id === next);
      const b = h?.kind === "role" ? beds.find((x) => x.id === h.id) : undefined;
      opts.onHover?.(p?.name ?? b?.title ?? null);
      if (still) draw();
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const moved = drag.moved;
    drag = null;
    if (moved > 6) return;
    const r = canvas.getBoundingClientRect();
    setPick(hit(e.clientX - r.left, e.clientY - r.top), true);
    if (still) draw();
  };
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    goal.dist = Math.min(extent * 5, Math.max(140, goal.dist * (1 + Math.sign(e.deltaY) * 0.12)));
    idle = 0;
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", () => (drag = null));
  canvas.addEventListener("wheel", onWheel, { passive: false });

  return {
    pick(p) {
      setPick(p, false);
      if (still) draw();
    },
    highlightSkill(key) {
      skill = key;
      idle = 0;
      if (still) draw();
    },
    turn(steps) {
      goal.yaw += steps * 0.35;
      idle = 0;
      if (still) {
        cam.yaw = goal.yaw;
        draw();
      }
    },
    zoom(by) {
      goal.dist = Math.min(extent * 5, Math.max(140, goal.dist * by));
      idle = 0;
      if (still) {
        cam.dist = goal.dist;
        draw();
      }
    },
    destroy() {
      window.clearInterval(timer);
      io?.disconnect();
      ro?.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
    },
  };
}
