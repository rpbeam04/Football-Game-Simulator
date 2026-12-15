/** Pause, skip and pacing for the live feed. The choices are remembered. */
import { h } from "./dom.ts";
import { readSetting, saveSetting } from "./storage.ts";

const SECONDS = [0.25, 0.5, 1, 2, 3, 5];
const DEFAULT_SECONDS = 1;

export interface LiveActions {
  /** toggles, and returns whether the feed is now paused */
  pause: () => boolean;
  skip: () => void;
  /** the pacing changed */
  retime: () => void;
}

export function liveControls(actions: LiveActions) {
  const stored = Number(readSetting("playSeconds"));
  const speed = h(
    "select",
    { id: "speed" },
    ...SECONDS.map((s) => h("option", { value: String(s) }, `${s} sec`)),
  );
  speed.value = String(SECONDS.includes(stored) ? stored : DEFAULT_SECONDS);
  speed.onchange = () => {
    saveSetting("playSeconds", speed.value);
    actions.retime();
  };

  const extra = h("input", { type: "checkbox", checked: readSetting("extraPause") !== "off" });
  extra.onchange = () => {
    saveSetting("extraPause", extra.checked ? "on" : "off");
    actions.retime();
  };

  const pause = h("button", {}, "Pause");
  pause.onclick = () => (pause.textContent = actions.pause() ? "Resume" : "Pause");

  return {
    element: h(
      "div",
      { className: "live-controls" },
      h("div", { className: "row" }, pause, h("button", { onclick: actions.skip }, "Skip to end")),
      h("div", { className: "row" }, h("label", { htmlFor: "speed" }, "Time between plays"), speed),
      h("label", { className: "toggle" }, "Extra second after scores and change of possession", extra),
    ),
    milliseconds: () => Number(speed.value) * 1000,
    extraPause: () => extra.checked,
  };
}
