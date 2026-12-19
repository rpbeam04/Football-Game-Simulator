export function bracketLayout(spec) {
    const matches = new Map(spec.matches.map((m) => [m.id, m]));
    const feeders = (m) => [m.a, m.b].flatMap((s) => ("winner" in s ? [matches.get(s.winner)] : []));
    const row = new Map();
    let next = 0;
    const place = (m) => {
        const feed = feeders(m);
        const y = feed.length ? feed.map(place).reduce((x, z) => x + z, 0) / feed.length : next++;
        row.set(m.id, y);
        return y;
    };
    place(spec.matches.at(-1));
    return { row, rows: next, column: (m) => spec.rounds.findIndex((r) => r.id === m.stage), feeders };
}
