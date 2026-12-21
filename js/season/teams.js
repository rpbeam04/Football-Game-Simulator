/** Every team that can play, by id: the FBS teams plus each FCS opponent wearing the shared FCS ratings. */
export function teamsById(fbs, fcsProfile, fcs) {
    const teams = new Map(fbs.map((t) => [t.id, t]));
    for (const { id, name } of fcs)
        teams.set(id, { ...fcsProfile, id, name, abbr: "FCS" });
    return teams;
}
