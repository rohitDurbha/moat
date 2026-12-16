// Lines that rise into place one after another. The timing is "Texts reveal" from transitions.dev.
import { Children, cloneElement, useEffect, useRef, useState } from "react";

export function Reveal({ as: Tag = "div", children, className = "", show, ...rest }) {
  const ref = useRef(null), [seen, setSeen] = useState(false);
  useEffect(() => {
    if (show !== undefined) return;
    const o = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), o.disconnect()), { threshold: 0.25 });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [show]);
  return (
    <Tag ref={ref} className={`t-stagger ${(show ?? seen) ? "is-shown" : ""} ${className}`} {...rest}>
      {Children.toArray(children).map((c, i) => cloneElement(c, { key: i, className: `t-stagger-line ${c.props.className ?? ""}`, style: { ...c.props.style, transitionDelay: `${i * 70}ms` } }))}
    </Tag>
  );
}
