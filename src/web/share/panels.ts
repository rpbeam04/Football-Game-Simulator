/** The panels a shareable picture is made of: tables, bars, tiles, team rows, a bracket. */
import type { Team } from "../../engine/types.ts";
import { bracketLayout } from "../../season/bracketLayout.ts";
import type { Match, Postseason } from "../../season/postseason.ts";
import type { GameRecord } from "../../season/types.ts";
import { teamColor, textOn } from "../dom.ts";
import { drawLogo, INK, LINE, MUTED, panel, roundRect, text, wrap, type FlexPanel, type Paint, type Panel } from "./canvas.ts";

export interface Bar {
  label: string;
  /** 0 to 1, the share of the track it fills */
  fill: number;
  value: string;
  color: string;
}

/** Horizontal bars with a label on the left and the value on the right. */
export function barsPanel(title: string | undefined, bars: Bar[], note?: string): Panel {
  const row = 40;
  const noteHeight = note ? 36 : 0;
  return panel(title, bars.length * row + noteHeight, (paint, x, y, width) => {
    if (note) text(paint, note, x, y + 22, { size: 22, color: MUTED, width });
    const labelWidth = Math.min(250, width * 0.3);
    const valueWidth = 100;
    const track = width - labelWidth - valueWidth - 20;
    bars.forEach((bar, i) => {
      const top = y + noteHeight + i * row;
      text(paint, bar.label, x, top + 27, { size: 24, width: labelWidth - 10 });
      roundRect(paint, x + labelWidth, top + 8, track, 24, 5, "#efefef");
      if (bar.fill > 0) roundRect(paint, x + labelWidth, top + 8, Math.max(6, track * Math.min(bar.fill, 1)), 24, 5, bar.color);
      text(paint, bar.value, x + width, top + 27, { size: 24, weight: 700, align: "right" });
    });
  });
}

export interface Tile {
  label: string;
  value: string;
  color?: string;
}

/** A row of big numbers. */
export function tilesPanel(tiles: Tile[]): Panel {
  return {
    height: 132,
    draw(paint, x, y, width) {
      const gap = 16;
      const w = (width - gap * (tiles.length - 1)) / tiles.length;
      tiles.forEach((tile, i) => {
        const left = x + i * (w + gap);
        roundRect(paint, left, y, w, 132, 16, "#ffffff", LINE);
        if (tile.color) {
          paint.ctx.fillStyle = tile.color;
          paint.ctx.fillRect(left + 14, y, w - 28, 6);
        }
        text(paint, tile.label, left + 18, y + 40, { size: 22, color: MUTED, width: w - 36 });
        text(paint, tile.value, left + 18, y + 96, { size: 46, weight: 800, width: w - 36, shrink: true });
      });
    },
  };
}

/** A table; the first column is left-aligned and the rest are centered. */
export function tablePanel(title: string | undefined, header: string[], rows: string[][], widths?: number[]): Panel {
  const row = 44;
  return panel(title, (rows.length + 1) * row, (paint, x, y, width) => {
    const total = (widths ?? header.map((_, i) => (i === 0 ? 2.2 : 1))).reduce((a, b) => a + b, 0);
    const unit = width / total;
    const edges = (widths ?? header.map((_, i) => (i === 0 ? 2.2 : 1))).reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w * unit], [0]);
    [header, ...rows].forEach((cells, r) => {
      const top = y + r * row;
      cells.forEach((cell, c) => {
        const style = { size: 23, weight: r === 0 ? 700 : 500, color: r === 0 ? MUTED : INK, width: edges[c + 1] - edges[c] - 8 };
        if (c === 0) text(paint, cell, x + edges[c], top + 30, style);
        else text(paint, cell, x + (edges[c] + edges[c + 1]) / 2, top + 30, { ...style, align: "center" });
      });
      paint.ctx.fillStyle = LINE;
      paint.ctx.fillRect(x, top + row - 1, width, r === 0 ? 2 : 1);
    });
  });
}

/** Plain lines of text. */
export function linesPanel(title: string | undefined, lines: string[], size = 24): Panel {
  const row = size + 14;
  return panel(title, lines.length * row, (paint, x, y, width) => {
    lines.forEach((line, i) => text(paint, line, x, y + (i + 1) * row - 10, { size, width }));
  });
}

/** Lines of text side by side: one list for each column. Text too long for its column shrinks to fit. */
export function columnsPanel(title: string | undefined, columns: string[][], size = 24): Panel {
  const row = size + 14;
  return panel(title, Math.max(...columns.map((c) => c.length)) * row, (paint, x, y, width) => {
    const gap = 28;
    const w = (width - gap * (columns.length - 1)) / columns.length;
    columns.forEach((lines, c) => lines.forEach((line, i) => text(paint, line, x + c * (w + gap), y + (i + 1) * row - 10, { size, width: w, shrink: true })));
  });
}

export interface Side {
  team: Team;
  /** shown after the name, such as a poll place */
  place?: string;
  score: string;
  winner?: boolean;
  /** points by quarter, shown beside the score */
  quarters?: string[];
}

/** Two teams on their colors with the scores, like the scorebug. */
export function scoreboardPanel(sides: [Side, Side], status: string): Panel {
  const rowHeight = 96;
  const statusHeight = 52;
  const fill = (paint: Paint, x: number, y: number, w: number, h: number, radii: number[], color: string) => {
    paint.ctx.beginPath();
    paint.ctx.roundRect(x, y, w, h, radii);
    paint.ctx.fillStyle = color;
    paint.ctx.fill();
  };
  return {
    height: rowHeight * 2 + statusHeight,
    draw(paint, x, y, width) {
      sides.forEach((side, i) => {
        const color = teamColor(side.team);
        const top = y + i * rowHeight;
        fill(paint, x, top, width, rowHeight, i === 0 ? [18, 18, 0, 0] : [0], color);
        const ink = textOn(color);
        drawLogo(paint, side.team, x + 20, top + 12, 72, color);
        const quarters = side.quarters ?? [];
        quarters.forEach((q, k) => text(paint, q, x + width - 150 - (quarters.length - 1 - k) * 56, top + 62, { size: 28, weight: 500, color: ink, align: "right" }));
        text(paint, `${side.place ? `${side.place} ` : ""}${side.team.name}`, x + 112, top + 62, { size: 38, weight: side.winner ? 800 : 600, color: ink, width: width - 112 - 170 - quarters.length * 56 });
        text(paint, side.score, x + width - 28, top + 66, { size: 58, weight: 800, color: ink, align: "right" });
      });
      const bottom = y + rowHeight * 2;
      fill(paint, x, bottom, width, statusHeight, [0, 0, 18, 18], INK);
      text(paint, status, x + 24, bottom + 34, { size: 24, weight: 600, color: "#ffffff", width: width - 48 });
    },
  };
}

export interface Chip {
  team: Team;
  text: string;
  sub?: string;
}

/** Teams with a logo and a line or two of text, in columns. */
/** `byColumn` fills the first column top to bottom, then the next (a ranking); otherwise rows left to right. */
export function chipsPanel(title: string, chips: Chip[], columns: number, row = 64, logo = 48, byColumn = false): Panel {
  const rows = Math.ceil(chips.length / columns);
  return panel(title, rows * row, (paint, x, y, width) => {
    const w = width / columns;
    chips.forEach((chip, i) => {
      const [column, line] = byColumn ? [Math.floor(i / rows), i % rows] : [i % columns, Math.floor(i / columns)];
      const left = x + column * w;
      const top = y + line * row;
      drawLogo(paint, chip.team, left, top + (row - logo) / 2, logo, "#ffffff");
      const inset = logo + 12;
      const size = row < 60 ? 22 : 24;
      text(paint, chip.text, left + inset, top + (chip.sub ? row / 2 - 2 : row / 2 + size * 0.35), { size, weight: 700, width: w - inset - 10 });
      if (chip.sub) text(paint, chip.sub, left + inset, top + row / 2 + 22, { size: 20, color: MUTED, width: w - inset - 10 });
    });
  });
}

/** The playoff bracket from the games played; the layout is the same as the web page's. It shrinks to fit. */
export function bracketPanel(spec: Postseason, records: GameRecord[], teams: (id: string) => Team, seeds: Map<string, number>): Panel {
  const layout = bracketLayout(spec);
  const rowHeight = 78;
  const byId = new Map(records.map((r) => [r.id, r]));
  const natural = layout.rows * rowHeight + 36;
  return panel("Playoff", natural, (paint, x, y, width) => {
    const columns = spec.rounds.length + 1;
    const gap = 26;
    const w = (width - gap * (columns - 1)) / columns;
    const rh = rowHeight;
    const top = (row: number) => y + 36 + row * rh;
    const left = (col: number) => x + col * (w + gap);
    spec.rounds.forEach((round, i) => text(paint, round.name.replace("Playoff ", "").replace("National championship", "Final").replace("Conference championships", "Conf. final").replace(/^./, (c) => c.toUpperCase()), left(i), y + 14, { size: 20, weight: 700, color: MUTED, width: w }));
    text(paint, "Champion", left(columns - 1), y + 14, { size: 20, weight: 700, color: MUTED, width: w });
    const boxHeight = Math.min(66, rh - 10);
    const middle = (m: Match) => top(layout.row.get(m.id)!) + rh / 2;

    // lines first, so the boxes sit on top of them
    paint.ctx.strokeStyle = "#999999";
    paint.ctx.lineWidth = 2;
    const link = (from: Match, to: Match) => {
      const [x1, x2] = [left(layout.column(from)) + w, left(layout.column(to))];
      paint.ctx.beginPath();
      paint.ctx.moveTo(x1, middle(from));
      paint.ctx.lineTo((x1 + x2) / 2, middle(from));
      paint.ctx.lineTo((x1 + x2) / 2, middle(to));
      paint.ctx.lineTo(x2, middle(to));
      paint.ctx.stroke();
    };
    for (const m of spec.matches) for (const f of layout.feeders(m)) link(f, m);
    const final = spec.matches.at(-1)!;
    paint.ctx.beginPath();
    paint.ctx.moveTo(left(columns - 2) + w, middle(final));
    paint.ctx.lineTo(left(columns - 1), middle(final));
    paint.ctx.stroke();

    const half = boxHeight / 2;
    for (const m of spec.matches) {
      const record = byId.get(m.id);
      if (!record) continue;
      const [bx, by] = [left(layout.column(m)), middle(m) - half];
      roundRect(paint, bx, by, w, boxHeight, 8, "#ffffff", LINE);
      ([[record.home, 0], [record.away, 1]] as const).forEach(([id, side]) => {
        const team = teams(id);
        const won = record.winner === id;
        const line = by + side * half;
        const color = teamColor(team);
        paint.ctx.fillStyle = color;
        paint.ctx.fillRect(bx + 1, line + (side === 0 ? 4 : 0), 8, half - (side === 0 ? 4 : 4));
        drawLogo(paint, team, bx + 14, line + (half - 24) / 2, 24, "#ffffff");
        const seed = seeds.get(id);
        text(paint, `${seed ? `${seed} ` : ""}${team.abbr}`, bx + 44, line + half / 2 + 7, { size: 19, weight: won ? 800 : 500, width: w - 44 - 36 });
        text(paint, String(record.score[side]), bx + w - 10, line + half / 2 + 7, { size: 20, weight: won ? 800 : 500, align: "right" });
      });
    }
    const champ = byId.get(final.id);
    if (champ) {
      const team = teams(champ.winner);
      const color = teamColor(team);
      const [bx, by] = [left(columns - 1), middle(final) - 40];
      roundRect(paint, bx, by, w, 80, 10, color);
      drawLogo(paint, team, bx + w / 2 - 22, by + 6, 44, color);
      text(paint, team.abbr, bx + w / 2, by + 68, { size: 20, weight: 800, color: textOn(color), align: "center", width: w - 8 });
    }
  });
}

export interface Score {
  /** e.g. "2nd 8:12 · ALA 7, UK 0" */
  head: string;
  /** what happened */
  text: string;
  /** the scoring team's color */
  color: string;
  /** points the play and its try were worth, and its length in yards; they rank the plays when only some fit */
  points?: number;
  yards?: number;
}

/** The plays to show when only `n` fit: the first, the last, then the biggest by points and yards, in game order. */
export function pickScores(scores: Score[], n: number): Score[] {
  if (n >= scores.length) return scores;
  const chosen = new Set([0, scores.length - 1]);
  const ranked = scores.map((_, i) => i).filter((i) => !chosen.has(i))
    .sort((a, b) => (scores[b].points ?? 0) - (scores[a].points ?? 0) || (scores[b].yards ?? 0) - (scores[a].yards ?? 0) || a - b);
  for (const i of ranked) if (chosen.size < n) chosen.add(i);
  return scores.filter((_, i) => chosen.has(i));
}

/**
 * Scoring plays: when, the score after it, and what happened (up to two lines). `compact` keeps one line each, and `more`
 * adds a closing line for the plays left out.
 */
export function scoringPanel(title: string, scores: Score[], compact = false, more = 0, columns = 1): Panel {
  const textWidth = 1080 - 2 * 44 - 56 - 22; // the picture's width less its margins, the panel's padding and the color bar
  const lines = scores.map((s) => (compact ? [s.text] : wrap(s.text, textWidth, 24)));
  const heights = lines.map((l) => (compact ? 58 : 42 + l.length * 30 + 12));
  const note = more > 0 ? 40 : 0;
  // with several columns the plays run down the first column, then the next
  const perColumn = Math.ceil(scores.length / columns);
  const sum = (from: number, to: number) => heights.slice(from, to).reduce((a, b) => a + b, 0);
  const tallest = Math.max(...Array.from({ length: columns }, (_, c) => sum(c * perColumn, (c + 1) * perColumn)));
  return panel(title, tallest + note, (paint, x, y, width) => {
    const gap = 28;
    const w = (width - gap * (columns - 1)) / columns;
    scores.forEach((s, i) => {
      const column = Math.floor(i / perColumn);
      const [left, top] = [x + column * (w + gap), y + sum(column * perColumn, i)];
      paint.ctx.fillStyle = s.color;
      paint.ctx.fillRect(left, top + 6, 8, heights[i] - 12);
      text(paint, s.head, left + 22, top + 26, { size: 22, weight: 700, color: MUTED, width: w - 22 });
      lines[i].forEach((line, k) => text(paint, line, left + 22, top + (compact ? 52 : 58 + k * 30), { size: 24, width: w - 22, shrink: columns > 1 }));
    });
    const top = y + tallest;
    if (more > 0) text(paint, `+ ${more} more scoring ${more === 1 ? "play" : "plays"}`, x + 22, top + 28, { size: 22, color: MUTED });
  });
}

/** The scoring box takes the room that is left: in full, then one line each, then the first, last and biggest plays and a count of the rest. */
export function scoringFlex(title: string, scores: Score[]): FlexPanel {
  return {
    min: scoringPanel(title, scores.slice(0, 2), true).height,
    build(room) {
      const full = scoringPanel(title, scores);
      if (full.height <= room) return full;
      const compact = scoringPanel(title, scores, true);
      if (compact.height <= room) return compact;
      const n = Math.min(scores.length - 1, Math.max(2, Math.floor((room - 54 - 22 - 40) / 58)));
      return scoringPanel(title, pickScores(scores, n), true, scores.length - n);
    },
  };
}

/** The rest of a ranking in as many rows of columns as there is room for. */
export function moreFlex(title: string, chips: Chip[], columns: number, row: number, logo: number): FlexPanel {
  return {
    min: chipsPanel(title, chips.slice(0, columns * 2), columns, row, logo, true).height,
    build(room) {
      const rows = Math.max(2, Math.floor((room - 54 - 22) / row));
      return chipsPanel(title, chips.slice(0, rows * columns), columns, row, logo, true);
    },
  };
}

export interface Row {
  team: Team;
  head: string;
  sub: string;
  right?: string;
}

/** A list of two-line rows, each with a logo; used for the Heisman finalists. */
export function listPanel(title: string, rows: Row[]): Panel {
  const row = 74;
  return panel(title, rows.length * row, (paint, x, y, width) => {
    rows.forEach((r, i) => {
      const top = y + i * row;
      drawLogo(paint, r.team, x, top + 8, 56, "#ffffff");
      text(paint, r.head, x + 72, top + 30, { size: 26, weight: 700, width: width - 72 - 110 });
      text(paint, r.sub, x + 72, top + 58, { size: 21, color: MUTED, width: width - 72 - 110 });
      if (r.right) text(paint, r.right, x + width, top + 40, { size: 28, weight: 800, align: "right" });
    });
  });
}
