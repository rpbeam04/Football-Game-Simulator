/** Runs a long series off the main thread so the page stays responsive. */
import { simulateSeries } from "../engine/series.js";
self.onmessage = (message) => {
    const { home, away, config, games, ...options } = message.data;
    self.postMessage(simulateSeries(home, away, config, games, options));
};
