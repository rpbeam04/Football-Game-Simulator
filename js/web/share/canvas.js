import { logoFiles, logoFolder, teamColor, textOn } from "../dom.js";
export const WIDTH = 1080;
export const PAD = 44;
export const RATIOS = [["3:4 tall", [3, 4]], ["4:5", [4, 5]], ["1:1 square", [1, 1]], ["9:16 story", [9, 16]], ["4:3 wide", [4, 3]]];
export const INK = "#111111";
export const MUTED = "#666666";
export const LINE = "#dddddd";
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
export function text(paint, value, x, y, style = {}) {
    const { ctx } = paint;
    const { weight = 500, color = INK, align = "left", width } = style;
    let size = style.size ?? 26;
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (width && style.shrink) {
        while (size > 8 && ctx.measureText(value).width > width) {
            size -= 1;
            ctx.font = `${weight} ${size}px ${FONT}`;
        }
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    let shown = value;
    if (width && ctx.measureText(shown).width > width) {
        while (shown.length > 1 && ctx.measureText(`${shown}…`).width > width)
            shown = shown.slice(0, -1);
        shown = `${shown.trimEnd()}…`;
    }
    ctx.fillText(shown, x, y);
}
/** Breaks text into lines no wider than `width`, at most `limit` of them (the last is shortened with an ellipsis). Sizes are as drawn at full scale. */
export function wrap(value, width, size, weight = 500, limit = 2) {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = `${weight} ${size}px ${FONT}`;
    const lines = [];
    let line = "";
    for (const word of value.split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > width) {
            lines.push(line);
            line = word;
        }
        else
            line = next;
    }
    lines.push(line);
    if (lines.length > limit) {
        const kept = lines.slice(0, limit);
        kept[limit - 1] = `${kept[limit - 1]} ${lines.slice(limit).join(" ")}`;
        return kept;
    }
    return lines;
}
export function roundRect(paint, x, y, w, h, radius, fill, stroke) {
    const { ctx } = paint;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
    }
}
/** The team's logo for the color it sits on, or its abbreviation on its color when it has no logo file. */
export function drawLogo(paint, team, x, y, size, background) {
    const image = paint.logos.get(`${team.id}|${logoFiles(team, background)[0]}`);
    if (image) {
        paint.ctx.drawImage(image, x, y, size, size);
        return;
    }
    const color = teamColor(team);
    roundRect(paint, x, y, size, size, size / 2, color);
    text(paint, team.abbr, x + size / 2, y + size / 2 + size * 0.14, { size: size * 0.34, weight: 700, color: textOn(color), align: "center", width: size * 0.84, shrink: true });
}
function loadImage(url) {
    return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = url;
    });
}
/** Loads the logo a team has on the given background; the other version stands in when the first is missing. */
async function preload(teams, backgrounds) {
    const logos = new Map();
    const jobs = [];
    for (const team of teams) {
        for (const background of [...backgrounds, teamColor(team)]) {
            const [first, second] = logoFiles(team, background);
            const key = `${team.id}|${first}`;
            if (logos.has(key))
                continue;
            logos.set(key, null);
            jobs.push((async () => {
                logos.set(key, (await loadImage(`${logoFolder()}${first}.png`)) ?? (second ? await loadImage(`${logoFolder()}${second}.png`) : null));
            })());
        }
    }
    await Promise.all(jobs);
    return logos;
}
/** A panel with a title: the content is drawn inside it. */
export function panel(title, contentHeight, content) {
    const top = title ? 54 : 22;
    return {
        height: top + contentHeight + 22,
        draw(paint, x, y, width, height) {
            roundRect(paint, x, y, width, height, 18, "#ffffff", LINE);
            if (title)
                text(paint, title, x + 28, y + 40, { size: 28, weight: 700 });
            content(paint, x + 28, y + top, width - 56, height - top - 22);
        },
    };
}
const GAP = 18;
/** how far a panel may be squeezed to fit, as a fraction of its height */
const SHRINK = 0.72;
/** the squeeze a card accepts to make room for its flex panel */
const FLEX_SHRINK = 0.9;
export async function renderCard(spec, ratio) {
    const height = Math.round((WIDTH * ratio[1]) / ratio[0]);
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const logos = await preload(spec.teams, ["#ffffff", spec.accent ?? INK, "#111111"]);
    const paint = { ctx, logos };
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(0, 0, WIDTH, height);
    // header band
    const accent = spec.accent ?? INK;
    const headerHeight = spec.subtitle ? 132 : 108;
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, WIDTH, headerHeight);
    const ink = textOn(accent);
    const logoSize = 76;
    const shown = spec.teams.slice(0, 2);
    shown.forEach((team, i) => drawLogo(paint, team, WIDTH - PAD - logoSize - i * (logoSize + 12), (headerHeight - logoSize) / 2, logoSize, accent));
    const titleWidth = WIDTH - 2 * PAD - shown.length * (logoSize + 12);
    text(paint, spec.title, PAD, spec.subtitle ? 62 : 68, { size: 44, weight: 800, color: ink, width: titleWidth });
    if (spec.subtitle)
        text(paint, spec.subtitle, PAD, 105, { size: 26, color: ink, width: titleWidth });
    // panels, until the picture is full
    const footerHeight = 58;
    let y = headerHeight + GAP;
    const bottom = height - footerHeight - GAP;
    // as many panels as fit, from the top; if they are slightly too tall they are all squeezed a little. A flex panel
    // (last) takes the room that is left, and only comes along if the others need no more than a slight squeeze.
    const room = bottom - y;
    const fixed = spec.panels.filter((p) => "height" in p);
    const flex = spec.panels.find((p) => "build" in p);
    const heightOf = (n) => fixed.slice(0, n).reduce((sum, p) => sum + p.height + GAP, -GAP);
    let count = fixed.length;
    let withFlex = !!flex;
    let scale = 1;
    for (; count > 1; count--) {
        scale = Math.min(1, room / (heightOf(count) + (flex && count === fixed.length ? GAP + flex.min : 0)));
        if (flex && count === fixed.length && scale >= FLEX_SHRINK)
            break;
        withFlex = false;
        scale = Math.min(1, room / heightOf(count));
        if (scale >= SHRINK)
            break;
    }
    if (count === 1)
        scale = Math.min(1, room / fixed[0].height);
    const drawn = fixed.slice(0, count);
    if (flex && withFlex && count === fixed.length)
        drawn.push(flex.build(room / scale - heightOf(count) - GAP));
    for (const p of drawn) {
        ctx.save();
        ctx.translate(PAD, y);
        ctx.scale(scale, scale);
        p.draw(paint, 0, 0, (WIDTH - 2 * PAD) / scale, p.height);
        ctx.restore();
        y += (p.height + GAP) * scale;
    }
    text(paint, spec.footer, PAD, height - 22, { size: 22, color: MUTED, width: WIDTH - 2 * PAD - 260 });
    text(paint, "Beam Brackets", WIDTH - PAD, height - 22, { size: 22, weight: 700, color: MUTED, align: "right" });
    return canvas;
}
