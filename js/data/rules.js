/** The eras of data/nfl/rules.json, each listing only what changed; the latest era starting by `season` wins. */
export function rulesInForce(eras, season) {
    const current = {};
    for (const era of eras)
        if (era.from <= season)
            Object.assign(current, { regular: era.regular ?? current.regular, playoff: era.playoff ?? current.playoff });
    return current;
}
