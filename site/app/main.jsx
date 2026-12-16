import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import "./styles.css";
import { BotShape } from "./kit/Bot.jsx";
import { Bar } from "./sections/Bar.jsx";
import { Opening } from "./sections/Opening.jsx";
import { Story } from "./sections/Story.jsx";
import { Speed } from "./sections/Speed.jsx";
import { Tower } from "./sections/Tower.jsx";
import { Raise } from "./sections/Raise.jsx";
import { Shallow } from "./sections/Shallow.jsx";
import { Ending } from "./sections/Ending.jsx";

function Page() {
  // The page is drawn after the browser has looked for the part that a link points to, so look again.
  useEffect(() => {
    const part = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (part) document.fonts.ready.then(() => part.scrollIntoView({ behavior: "instant" }));
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <BotShape />
      <Bar />
      <main>
        <Opening />
        <Story />
        <Speed />
        <Tower />
        <Raise />
        <Shallow />
      </main>
      <Ending />
    </MotionConfig>
  );
}

createRoot(document.getElementById("root")).render(<Page />);
