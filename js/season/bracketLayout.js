export function bracketLayout(spec) {
    const matches = new Map(spec.matches.map((m) => [m.id, m]));
    const feeders = (m) => [m.a, m.b].flatMap((s) => ("winner" in s ? [matches.get(s.winner)] : "among" in s ? s.among.map((id) => matches.get(id)) : []));
    const row = new Map();
    let next = 0;
    const place = (m) => {
        if (row.has(m.id))
            return row.get(m.id); // a game that feeds several others (the NFL reseeds) is placed once
        const feed = feeders(m);
        const y = m.row ?? (feed.length ? feed.map(place).reduce((x, z) => x + z, 0) / feed.length : next++);
        feed.forEach(place);
        row.set(m.id, y);
        return y;
    };
    place(spec.matches.at(-1));
    const rows = Math.max(next, ...[...row.values()].map((y) => Math.floor(y) + 1));
    return { row, rows, column: (m) => spec.rounds.findIndex((r) => r.id === m.stage), feeders };
}
