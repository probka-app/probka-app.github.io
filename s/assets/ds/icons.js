// YuVi Design System icons for the clean site (24×24 strokes, original work, no third-party icon set).
// The first 10 are a JS port of uvt-core design/yuvi-ds/v0.1/icons.svg (commit a34730d, unchanged paths).
// The rest are v0.2 CANDIDATES drawn for Studio navigation and tools; they need owner approval like the palette.
export const ICONS = {
  // --- DS v0.1 (a34730d)
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  run: '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4.5v4h4"/>',
  compare: '<rect x="3.5" y="5" width="7" height="14" rx="1.5"/><rect x="13.5" y="5" width="7" height="14" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  file: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/>',
  sound: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>',
  mute: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  // --- v0.2 candidates (PRODUCT-004-R2-A)
  home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5v10h11v-10"/>',
  tools: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  lab: '<path d="M9.5 4h5M10.5 4v5.5L5.5 18a1.5 1.5 0 0 0 1.3 2.2h10.4a1.5 1.5 0 0 0 1.3-2.2l-5-8.5V4"/><path d="M8 14.5h8"/>',
  film: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 5v14M16 5v14M4 9.5h4M16 9.5h4M4 14.5h4M16 14.5h4"/>',
  user: '<circle cx="12" cy="9" r="3.5"/><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17.5l4.5-4.5 3 3 2.5-2.5 4 4"/>',
  wave: '<path d="M4 12h1.5M7.5 8.5v7M10.5 5.5v13M13.5 9v6M16.5 7v10M19.5 11v2"/>',
  frame: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M10.5 9.8v4.4l3.8-2.2z"/>',
  clip: '<rect x="3.5" y="7" width="12" height="10" rx="2"/><path d="M15.5 10.5l5-2.5v8l-5-2.5"/>',
  key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12h9M17.5 12v3M20.5 12v2"/>',
  voice: '<rect x="9.5" y="4" width="5" height="10" rx="2.5"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3"/>',
  spark: '<path d="M12 4v4M12 16v4M4 12h4M16 12h4M7 7l2.2 2.2M14.8 14.8L17 17M17 7l-2.2 2.2M9.2 14.8L7 17"/>',
  cut: '<circle cx="7" cy="17" r="2.5"/><circle cx="17" cy="17" r="2.5"/><path d="M8.8 15.2L17 5M15.2 15.2L7 5"/>',
  adjust: '<path d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="11" cy="17" r="1.8"/>',
  idea: '<path d="M9 17.5h6M10 20.5h4"/><path d="M8.5 14.5a5.5 5.5 0 1 1 7 0c-.7.6-1 1.3-1 2H9.5c0-.7-.3-1.4-1-2z"/>',
  cube: '<path d="M12 3.8l7.5 4.2v8L12 20.2 4.5 16V8z"/><path d="M4.5 8L12 12.2 19.5 8M12 12.2v8"/>',
  edit: '<path d="M5 19l1-4 9.5-9.5 3 3L9 18z"/><path d="M13.5 7.5l3 3"/>',
  dot: '<circle cx="12" cy="12" r="2.5"/>',
  // --- NAVIGATION-001 candidates (shared folder navigation, ds/nav.js)
  back: '<path d="M19 12H5.5"/><path d="M11 6l-6 6 6 6"/>',
  code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/><path d="M13.5 5.5l-3 13"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
};
// legacy emoji in older PageSpecs / imported catalogs → nearest DS icon (rendered in the neutral text colour)
export const EMOJI = { "🏠": "home", "🧰": "tools", "🧪": "lab", "🎞️": "film", "👤": "user", "🖼️": "image", "🎚️": "wave", "🔍": "frame", "🎥": "clip",
  "🗣️": "voice", "✨": "spark", "🎬": "cut", "🪄": "adjust", "💡": "idea", "🏗️": "cube", "🧩": "cube", "✏️": "edit" };
export function iconSvg(name, cls = "yv-icon") {
  const k = Object.hasOwn(ICONS, name) ? name : Object.hasOwn(EMOJI, name) ? EMOJI[name] : "dot";
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[k]}</svg>`;
}
