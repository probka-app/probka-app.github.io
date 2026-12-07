// Synthetic demo set for YUVI-MP-002 (drawn in the browser; no real products, people or third-party photos).
// Covers: two views of one SKU, iPhone-style EXIF rotation, transparent PNG, exact duplicate, broken file,
// a photo without SKU, a missing SKU and two SKUs whose file names collide.
import { withExifOrientation } from "../engine.js";

export const DEMO_SKUS = ["SKU-100", "SKU-200", "SKU-300", "SKU-400", "SKU-500", "SKU 600", "SKU_600"].join("\n");

function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
const blobOf = (c, t, q) => new Promise(r => c.toBlob(r, t, q));

function product(w, h, { label, color, bg = "#e9e6df", transparent = false, marker = true }) {
  const c = canvas(w, h), x = c.getContext("2d");
  if (!transparent) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  // a simple "box" product with a lid, so cropping or rotation is easy to see
  const bw = w * 0.5, bh = h * 0.45, bx = (w - bw) / 2, by = h * 0.32;
  x.fillStyle = color; x.fillRect(bx, by, bw, bh);
  x.fillStyle = "rgba(0,0,0,.18)"; x.fillRect(bx, by, bw, bh * 0.12);
  x.fillStyle = "#222"; x.font = `bold ${Math.round(Math.min(w, h) * 0.07)}px system-ui, sans-serif`; x.textAlign = "center";
  x.fillText(label, w / 2, h * 0.2);
  if (marker) { // red "TOP" bar and corner squares: they must stay visible after "fit without cropping"
    x.fillStyle = "#d22"; x.fillRect(0, 0, w, Math.max(4, h * 0.02));
    x.fillStyle = "#1a6"; for (const [px, py] of [[0, 0], [w - 24, 0], [0, h - 24], [w - 24, h - 24]]) x.fillRect(px, py, 24, 24);
  }
  return c;
}

export async function demoFiles() {
  const F = (parts, name, type) => new File(parts, name, { type });
  const a1 = await blobOf(product(1600, 1000, { label: "SKU-100 · вид 1", color: "#4a7bd0" }), "image/jpeg", 0.9);
  const a2 = await blobOf(product(1000, 1600, { label: "SKU-100 · вид 2", color: "#4a7bd0" }), "image/jpeg", 0.9);
  // iPhone-like: pixels stored sideways + EXIF orientation 6 ("rotate 90° clockwise to display")
  const disp = product(900, 1400, { label: "SKU-200 ↑", color: "#c9853a" });
  const stored = canvas(1400, 900), sx = stored.getContext("2d");
  sx.translate(0, 900); sx.rotate(-Math.PI / 2); sx.drawImage(disp, 0, 0);
  const rot = withExifOrientation(new Uint8Array(await (await blobOf(stored, "image/jpeg", 0.9)).arrayBuffer()), 6);
  const png = new Uint8Array(await (await blobOf(product(1200, 1200, { label: "SKU-300", color: "#7a4ad0", transparent: true }), "image/png")).arrayBuffer());
  const broken = new Uint8Array(4096); broken.set([0xff, 0xd8, 0xff, 0xe0]); for (let i = 4; i < broken.length; i++) broken[i] = (i * 37) & 0xff;
  const other = await blobOf(product(800, 800, { label: "без SKU", color: "#888" }), "image/jpeg", 0.85);
  const s6a = await blobOf(product(700, 900, { label: "SKU 600", color: "#2a9" }), "image/jpeg", 0.85);
  const s6b = await blobOf(product(900, 700, { label: "SKU_600", color: "#a29" }), "image/jpeg", 0.85);
  const small = await blobOf(product(320, 240, { label: "SKU-100 · мале", color: "#4a7bd0" }), "image/jpeg", 0.85);
  return [
    F([a1], "SKU-100_1.jpg", "image/jpeg"), F([a2], "SKU-100_2.jpg", "image/jpeg"), F([small], "sku-100 (3).jpg", "image/jpeg"),
    F([rot], "SKU-200.jpg", "image/jpeg"),
    F([png], "SKU-300.png", "image/png"), F([png], "SKU-300 copy.png", "image/png"),
    F([broken], "SKU-400_1.jpg", "image/jpeg"),
    F([other], "IMG_0042.jpg", "image/jpeg"),
    F([s6a], "SKU 600_1.jpg", "image/jpeg"), F([s6b], "SKU_600_1.jpg", "image/jpeg"),
  ];
}
