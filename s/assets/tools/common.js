// Shared helpers for browser tools (one mechanism reused by all products).
import { h, svg } from "../core.js";

export function pickFile(accept, text, onFile) {
  const inp = h("input", { type: "file", accept, style: "display:none" });
  const box = h("label", { class: "drop" }, inp, h("div", { class: "drop-ic", "aria-hidden": "true" }, svg("file")), h("div", {}, text));
  inp.onchange = () => { const f = inp.files?.[0]; if (f) onFile(f); inp.value = ""; };
  box.addEventListener("dragover", e => e.preventDefault());
  box.addEventListener("drop", e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); });
  return box;
}
export function loadImage(file) {
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file); const im = new Image();
    im.onload = () => ok(im); im.onerror = () => { URL.revokeObjectURL(u); no(new Error("decode")); }; im.src = u;
  });
}
export function seg(items, value, onChange) {
  const box = h("div", { class: "seg", role: "group" });
  for (const [v, label] of items) {
    const b = h("button", { type: "button", "aria-pressed": String(v === value) }, label);
    b.onclick = () => { for (const x of box.children) x.setAttribute("aria-pressed", "false"); b.setAttribute("aria-pressed", "true"); onChange(v); };
    box.append(b);
  }
  return box;
}
