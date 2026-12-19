/**
 * Adjustable text size. Every size in style.css is in rem, so changing the root
 * size scales text, spacing and controls together and the layout keeps its shape.
 */
import { h } from "./dom.js";
import { readSetting, saveSetting } from "./storage.js";
/** Percent of the browser's own text size. */
const SIZES = [100, 115, 130, 145, 160];
const DEFAULT = 1;
const KEY = "textSize";
export function textSizeButtons() {
    const stored = Number(readSetting(KEY) ?? DEFAULT);
    let index = SIZES[stored] ? stored : DEFAULT;
    const smaller = h("button", { ariaLabel: "Smaller text" }, "A−");
    const larger = h("button", { ariaLabel: "Larger text" }, "A+");
    const apply = () => {
        document.documentElement.style.fontSize = `${SIZES[index]}%`;
        smaller.disabled = index === 0;
        larger.disabled = index === SIZES.length - 1;
    };
    const step = (by) => {
        index += by;
        apply();
        saveSetting(KEY, String(index));
    };
    smaller.onclick = () => step(-1);
    larger.onclick = () => step(1);
    apply();
    return h("div", { className: "text-size" }, smaller, larger);
}
