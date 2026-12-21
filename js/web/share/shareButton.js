/** A button that opens a preview of a shareable picture, with a choice of shape, and shares or saves it as a PNG. */
import { h } from "../dom.js";
import { RATIOS, renderCard } from "./canvas.js";
let ratioIndex = 0; // 3:4 tall is the default; the choice is kept while the page is open
/** The button, centered on a row of its own; pages put it at the bottom. */
export function shareButton(build, name) {
    return h("div", { className: "sharerow" }, h("button", { onclick: () => openDialog(build, name) }, "Share as picture"));
}
function openDialog(build, name) {
    const dialog = h("dialog", { className: "sharedialog" });
    const preview = h("img", { alt: "Preview of the picture to share" });
    const status = h("p", { className: "muted" }, "Drawing…");
    let blob;
    const shape = h("select", { ariaLabel: "Shape" }, ...RATIOS.map(([label], i) => h("option", { value: String(i) }, label)));
    shape.value = String(ratioIndex);
    const file = () => new File([blob], `${name}.png`, { type: "image/png" });
    const share = h("button", { className: "primary", disabled: true, onclick: async () => {
            try {
                await navigator.share({ files: [file()], title: name });
            }
            catch {
                // closed without sharing
            }
        } }, "Share");
    const save = h("button", { disabled: true, onclick: () => {
            const link = h("a", { href: URL.createObjectURL(blob), download: `${name}.png` });
            link.click();
            URL.revokeObjectURL(link.href);
        } }, "Save PNG");
    const close = h("button", { onclick: () => dialog.close() }, "Close");
    dialog.onclose = () => {
        URL.revokeObjectURL(preview.src);
        dialog.remove();
    };
    let drawing = 0;
    async function draw() {
        const mine = ++drawing;
        ratioIndex = Number(shape.value);
        share.disabled = save.disabled = true;
        status.textContent = "Drawing…";
        const canvas = await renderCard(build(), RATIOS[ratioIndex][1]);
        const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (mine !== drawing || !png)
            return; // a newer shape was chosen meanwhile
        blob = png;
        URL.revokeObjectURL(preview.src);
        preview.src = URL.createObjectURL(png);
        status.textContent = "";
        save.disabled = false;
        share.disabled = !(navigator.canShare?.({ files: [file()] }) ?? false);
        share.hidden = share.disabled;
    }
    shape.onchange = () => void draw();
    dialog.append(h("div", { className: "row" }, shape, share, save, close), status, preview);
    document.body.append(dialog);
    dialog.showModal();
    void draw();
}
