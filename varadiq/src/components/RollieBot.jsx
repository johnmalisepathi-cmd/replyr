import { useId } from "react";
import { vPoints } from "../lib/mandala.js";

// Rollie, the planner's AI helper: the VaradIQ mark with a face.
//   mood "idle"     floats, blinks now and then, rays turn slowly
//   mood "thinking" eyes look side to side, rays spin, little "o" mouth
//   mood "happy"    happy ^ ^ eyes, big smile, a small hop
//   mood "oops"     worried eyebrows, wobbly mouth
// Motion stops for people who ask their system for reduced motion.

const CSS = `
.rb-float{animation:rb-float 3.2s ease-in-out infinite;transform-origin:32px 32px}
.rb-rays{animation:rb-spin 26s linear infinite;transform-origin:32px 32px}
.rb-thinking .rb-rays{animation-duration:2.6s}
.rb-thinking .rb-float{animation:rb-float 1.4s ease-in-out infinite}
.rb-eye{animation:rb-blink 4.6s infinite;transform-box:fill-box;transform-origin:center}
.rb-pupils{animation:none}
.rb-thinking .rb-pupils{animation:rb-look 1.6s ease-in-out infinite}
.rb-happy .rb-float{animation:rb-hop .7s ease-out 2}
.rb-oops .rb-float{animation:rb-wobble .5s ease-in-out 2}
.rb-cheek{animation:rb-blush 3.2s ease-in-out infinite}
@keyframes rb-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.2px)}}
@keyframes rb-spin{to{transform:rotate(360deg)}}
@keyframes rb-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@keyframes rb-look{0%,100%{transform:translateX(0)}30%{transform:translateX(-1.6px)}70%{transform:translateX(1.6px)}}
@keyframes rb-hop{0%,100%{transform:translateY(0) scale(1)}40%{transform:translateY(-5px) scale(1.04,.97)}70%{transform:translateY(0) scale(1.03,.96)}}
@keyframes rb-wobble{0%,100%{transform:rotate(0)}25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}
@keyframes rb-blush{0%,100%{opacity:.55}50%{opacity:.85}}
@media (prefers-reduced-motion:reduce){.rb *{animation:none!important}}
`;

export default function RollieBot({ size = 56, mood = "idle", className = "" }) {
  const id = useId().replace(/:/g, "");
  const stops = ["#3b82f6", "#22d3ee", "#8bc34a"];
  const vs = Array.from({ length: 8 }, (_, k) => vPoints(32, 32, 29, k, 8, 0.2));
  const happy = mood === "happy";
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={`rb rb-${mood} ${className}`} aria-hidden="true">
      <style>{CSS}</style>
      <defs>
        {vs.map(({ tip, e1, e2 }, k) => (
          <linearGradient key={k} id={`${id}v${k}`} gradientUnits="userSpaceOnUse" x1={tip[0]} y1={tip[1]} x2={(e1[0] + e2[0]) / 2} y2={(e1[1] + e2[1]) / 2}>
            <stop offset="0" stopColor={stops[0]} />
            <stop offset=".55" stopColor={stops[1]} />
            <stop offset="1" stopColor={stops[2]} />
          </linearGradient>
        ))}
        <radialGradient id={`${id}f`} cx=".38" cy=".3" r=".8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".55" stopColor="#cffafe" />
          <stop offset="1" stopColor="#67e8f9" />
        </radialGradient>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor={stops[1]} stopOpacity=".45" />
          <stop offset="1" stopColor={stops[1]} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${id}h)`} />
      <g className="rb-float">
        <g className="rb-rays">
          {vs.map(({ tip, e1, e2 }, k) => (
            <polyline key={k} points={`${e1} ${tip} ${e2}`} fill="none" stroke={`url(#${id}v${k})`} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>
        {/* face */}
        <circle cx="32" cy="33" r="15.5" fill={`url(#${id}f)`} stroke="#22d3ee" strokeWidth="1.2" />
        <ellipse cx="27" cy="26.5" rx="4.5" ry="2.2" fill="#fff" opacity=".7" />
        <circle className="rb-cheek" cx="23.2" cy="37.2" r="2.6" fill="#fb7185" opacity=".6" />
        <circle className="rb-cheek" cx="40.8" cy="37.2" r="2.6" fill="#fb7185" opacity=".6" />
        {happy ? (
          <g fill="none" stroke="#0b1b3a" strokeWidth="1.9" strokeLinecap="round">
            <path d="M24.6 32.4q2.4-3 4.8 0" />
            <path d="M34.6 32.4q2.4-3 4.8 0" />
          </g>
        ) : (
          <g className="rb-pupils">
            <g className="rb-eye">
              <ellipse cx="27" cy="31.6" rx="2.5" ry="3.1" fill="#0b1b3a" />
              <circle cx="27.8" cy="30.4" r=".95" fill="#fff" />
            </g>
            <g className="rb-eye">
              <ellipse cx="37" cy="31.6" rx="2.5" ry="3.1" fill="#0b1b3a" />
              <circle cx="37.8" cy="30.4" r=".95" fill="#fff" />
            </g>
          </g>
        )}
        {mood === "oops" && (
          <g fill="none" stroke="#0b1b3a" strokeWidth="1.3" strokeLinecap="round">
            <path d="M24.5 27.2l4-1.4" />
            <path d="M39.5 27.2l-4-1.4" />
          </g>
        )}
        {mood === "thinking" ? (
          <ellipse cx="32" cy="39.4" rx="1.7" ry="2" fill="#0b1b3a" />
        ) : mood === "oops" ? (
          <path d="M28.2 40.2q1.9-1.4 3.8 0t3.8 0" fill="none" stroke="#0b1b3a" strokeWidth="1.5" strokeLinecap="round" />
        ) : happy ? (
          <path d="M27 37.6q5 6 10 0z" fill="#0b1b3a" stroke="#0b1b3a" strokeWidth="1.2" strokeLinejoin="round" />
        ) : (
          <path d="M28.4 38.4q3.6 3.2 7.2 0" fill="none" stroke="#0b1b3a" strokeWidth="1.7" strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}
