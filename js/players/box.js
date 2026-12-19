const blank = (p) => ({
    name: p.name, position: p.position, jersey: p.jersey,
    completions: 0, attempts: 0, passYards: 0, passTouchdowns: 0, interceptions: 0,
    carries: 0, rushYards: 0, rushTouchdowns: 0, receptions: 0, targets: 0, receivingYards: 0, receivingTouchdowns: 0,
    tackles: 0, sacks: 0, picks: 0, fieldGoalsMade: 0, fieldGoalsAttempted: 0, extraPointsMade: 0, extraPointsAttempted: 0, punts: 0,
});
export function playerBox(events, actors) {
    const lines = [{}, {}];
    const line = (side, p) => (p ? (lines[side][p.name] ??= blank(p)) : undefined);
    events.forEach((e, i) => {
        const a = actors[i];
        const [own, other] = e.offense === 0 ? [0, 1] : [1, 0];
        const scored = e.touchdown === e.offense;
        if (e.type === "rush") {
            const runner = line(own, a.rusher);
            if (runner) {
                runner.carries += 1;
                runner.rushYards += e.yards;
                if (scored)
                    runner.rushTouchdowns += 1;
            }
        }
        else if (e.type === "pass") {
            const passer = line(own, a.passer);
            const target = line(own, a.target);
            const caught = e.result === "complete" || e.result === "fumble";
            if (passer) {
                passer.attempts += 1;
                if (caught) {
                    passer.completions += 1;
                    passer.passYards += e.yards;
                    if (scored)
                        passer.passTouchdowns += 1;
                }
                if (e.result === "interception")
                    passer.interceptions += 1;
            }
            if (target) {
                target.targets += 1;
                if (caught) {
                    target.receptions += 1;
                    target.receivingYards += e.yards;
                    if (scored)
                        target.receivingTouchdowns += 1;
                }
            }
        }
        else if (e.type === "sack") {
            const sacker = line(other, a.sacker);
            if (sacker)
                sacker.sacks += 1;
        }
        else if (e.type === "fieldGoal" || e.type === "extraPoint") {
            const kicker = line(own, a.kicker);
            if (kicker) {
                if (e.type === "fieldGoal") {
                    kicker.fieldGoalsAttempted += 1;
                    if (e.result === "good")
                        kicker.fieldGoalsMade += 1;
                }
                else {
                    kicker.extraPointsAttempted += 1;
                    if (e.result === "good")
                        kicker.extraPointsMade += 1;
                }
            }
        }
        else if (e.type === "punt") {
            const punter = line(own, a.kicker);
            if (punter)
                punter.punts += 1;
        }
        const tackler = line(other, a.tackler);
        if (tackler)
            tackler.tackles += 1;
        const sacker = e.type === "sack" ? line(other, a.sacker) : undefined;
        if (sacker)
            sacker.tackles += 1; // a sack is also a tackle
        const picker = line(other, a.interceptor);
        if (picker)
            picker.picks += 1;
    });
    return lines;
}
