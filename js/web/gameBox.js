import { h, logo, teamColor, textOn } from "./dom.js";
export function gameBox(game, o) {
    const score = "score" in game ? game.score : null;
    const team = (side) => {
        const t = side === 0 ? o.home : o.away;
        const color = teamColor(t);
        const place = o.seeds?.get(t.id) ?? o.ranks?.get(t.id);
        const label = place !== undefined && (o.seeds || place <= 25) ? `${o.seeds ? "" : "#"}${place} ` : "";
        const winner = "winner" in game && game.winner === t.id;
        const element = h("div", { className: `team${winner ? " winner" : ""}${o.openTeam ? " link" : ""}`, style: `background:${color};color:${textOn(color)}` }, logo(t), h("span", { className: "name" }, h("small", {}, label), t.name, o.records?.has(t.id) ? h("small", { className: "record" }, o.records.get(t.id)) : null), h("span", { className: "score" }, score ? String(score[side]) : ""));
        if (o.openTeam) {
            element.onclick = (e) => {
                e.stopPropagation();
                o.openTeam(t.id);
            };
        }
        return element;
    };
    const airing = game.broadcast ? [h("span", { className: "airing" }, `${game.broadcast.day} ${game.broadcast.time} · ${game.broadcast.channel}`)] : [];
    const status = h("div", { className: "status" }, h("span", {}, score ? "Final" : "Upcoming"), h("span", {}, game.label ?? (game.neutral ? "Neutral site" : "")), ...airing);
    if (o.watch) {
        const box = h("input", { type: "checkbox", checked: o.watch.checked });
        box.onchange = () => o.watch.change(box.checked);
        status.replaceChildren(h("label", { className: "watch" }, box, "Watch live"), h("span", {}, game.label ?? ""), ...airing);
    }
    const element = h("div", { className: `scorebug gamebox${o.compact ? " compact" : ""}${o.open ? " clickable" : ""}` }, team(1), team(0), status);
    if (o.open) {
        element.tabIndex = 0;
        element.setAttribute("role", "button");
        element.onclick = (e) => {
            if (!e.target.closest(".watch"))
                o.open();
        };
        element.onkeydown = (e) => {
            if (e.key === "Enter")
                o.open();
        };
    }
    return element;
}
