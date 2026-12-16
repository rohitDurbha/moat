import { BOT } from "../moat/bot.js";

/** Holds the robot once, so that every other place on the page can point to it. */
export const BotShape = () => <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true"><symbol id="bot" viewBox="48 34 416 416"><path d={BOT} /></symbol></svg>;

/** The robot in the color of the text around it. One that gives its name stands on a name plate. */
export const Bot = ({ named }) => (
  <svg className="bot" viewBox={named ? "0 0 512 512" : "0 0 416 416"} aria-hidden="true">
    {named ? <><use href="#bot" x="56" y="0" width="400" height="400" /><rect x="96" y="428" width="320" height="64" rx="32" /></> : <use href="#bot" width="416" height="416" />}
  </svg>
);
