import { h } from "./dom.js";
/** A labeled dropdown that redraws the screen when changed. */
export function select(options, value, change, label) {
    const element = h("select", { ariaLabel: label }, ...options.map(([v, text]) => h("option", { value: v }, text)));
    element.value = value;
    element.onchange = () => change(element.value);
    return element;
}
