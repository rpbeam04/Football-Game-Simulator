export function h(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key === "style")
            element.setAttribute("style", String(value));
        else
            element[key] = value;
    }
    element.append(...children.filter((c) => c !== null && c !== false));
    return element;
}
function brightness(color) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) || 0);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
/** A team color that shows up on white. */
export function teamColor(team) {
    if (brightness(team.color) < 0.75)
        return team.color;
    return brightness(team.altColor) < 0.75 ? team.altColor : "#333333";
}
export function textOn(color) {
    return brightness(color) > 0.6 ? "#111111" : "#ffffff";
}
/** Where the logos are, and whether the league has a dark-background version of each (both leagues do). */
const logos = { folder: "logos/", dark: true };
export const logoFolder = () => logos.folder;
export function setLogos(folder, dark) {
    logos.folder = folder;
    logos.dark = dark;
}
/** The logo files to try, best first: the dark-background version on a dark color, the other on a light one. */
export function logoFiles(team, background) {
    const file = team.id.replace(/^fcs-/, "");
    return logos.dark ? [textOn(background) === "#ffffff" ? `${file}-dark` : file, file] : [file];
}
/**
 * The team's logo (npm run build:web copies data/logos to logos/). `background` is the color it sits on: the dark-background
 * version of the logo goes on dark colors, the other on light ones; a team's own color by default, white on plain pages.
 * Without a logo file (a team that is not in the 2026 download) the abbreviation is shown on the team's color.
 */
export function logo(team, background = teamColor(team)) {
    const color = teamColor(team);
    const element = h("span", { className: "logo", style: `background:${color};color:${textOn(color)}` });
    const variants = logoFiles(team, background);
    const show = () => {
        const name = variants.shift();
        if (!name) {
            element.classList.remove("image");
            element.replaceChildren(team.abbr);
            return;
        }
        const image = h("img", { src: `${logos.folder}${name}.png`, alt: "", loading: "lazy" });
        image.onerror = show;
        element.classList.add("image");
        element.replaceChildren(image);
    };
    show();
    return element;
}
export function card(title, ...children) {
    return h("section", { className: "card" }, title ? h("h2", {}, title) : null, ...children);
}
export function table(rows) {
    const [head, ...body] = rows;
    const line = (cells, tag) => h("tr", {}, ...cells.map((c) => h(tag, {}, typeof c === "object" ? c : String(c))));
    return h("div", { className: "scroll" }, h("table", {}, h("thead", {}, line(head, "th")), h("tbody", {}, ...body.map((row) => line(row, "td")))));
}
