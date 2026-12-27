import { useId } from "react";

// Rollie, the planner's AI helper: a little angel in VaradIQ colours.
//   mood "idle"     floats, blinks now and then, wings flutter slowly
//   mood "thinking" wings beat fast, halo glows, eyes look side to side, "o" mouth
//   mood "happy"    happy ^ ^ eyes, big smile, a small hop
//   mood "oops"     worried eyebrows, wobbly mouth, a little shake
// Motion stops for people who ask their system for reduced motion.

const CSS = `
.rb-float{animation:rb-float 3.2s ease-in-out infinite}
.rb-thinking .rb-float{animation-duration:1.6s}
.rb-happy .rb-float{animation:rb-hop .7s ease-out 2}
.rb-oops .rb-float{animation:rb-wobble .5s ease-in-out 2;transform-box:fill-box;transform-origin:center}
.rb-wl,.rb-wr{transform-box:fill-box;animation:rb-flap 1.6s ease-in-out infinite}
.rb-wl{transform-origin:100% 60%}
.rb-wr{transform-origin:0% 60%;animation-name:rb-flap-r}
.rb-thinking .rb-wl,.rb-thinking .rb-wr{animation-duration:.32s}
.rb-happy .rb-wl,.rb-happy .rb-wr{animation-duration:.5s}
.rb-halo{animation:rb-halo 3.2s ease-in-out infinite}
.rb-thinking .rb-halo{animation:rb-shine .8s ease-in-out infinite}
.rb-eye{animation:rb-blink 4.6s infinite;transform-box:fill-box;transform-origin:center}
.rb-thinking .rb-pupils{animation:rb-look 1.6s ease-in-out infinite}
.rb-cheek{animation:rb-blush 3.2s ease-in-out infinite}
@keyframes rb-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
@keyframes rb-flap{0%,100%{transform:rotate(0)}50%{transform:rotate(14deg)}}
@keyframes rb-flap-r{0%,100%{transform:rotate(0)}50%{transform:rotate(-14deg)}}
@keyframes rb-halo{0%,100%{transform:translateY(0);opacity:.85}50%{transform:translateY(-1px);opacity:1}}
@keyframes rb-shine{0%,100%{opacity:.7}50%{opacity:1;filter:drop-shadow(0 0 2px #a5f3fc)}}
@keyframes rb-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@keyframes rb-look{0%,100%{transform:translateX(0)}30%{transform:translateX(-1.5px)}70%{transform:translateX(1.5px)}}
@keyframes rb-hop{0%,100%{transform:translateY(0)}40%{transform:translateY(-5px)}70%{transform:translateY(0)}}
@keyframes rb-wobble{0%,100%{transform:rotate(0)}25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}
@keyframes rb-blush{0%,100%{opacity:.5}50%{opacity:.8}}
@media (prefers-reduced-motion:reduce){.rb *{animation:none!important}}
`;

const FEATHER = "M28 14C22 4 10 0 2 3c4 2 6 4 7 6-4-1-7 0-8 2 4 0 7 1 8 3-3 0-5 2-5 4 5-2 11-1 16 2 4-1 7-3 8-6z";

export default function RollieBot({ size = 56, mood = "idle", className = "" }) {
  const id = useId().replace(/:/g, "");
  const happy = mood === "happy";
  return (
    <svg viewBox="-4 0 72 64" width={(size * 72) / 64} height={size} className={`rb rb-${mood} ${className}`} aria-hidden="true">
      <style>{CSS}</style>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset=".55" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#8bc34a" />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e0f7ff" />
          <stop offset="1" stopColor="#7dd3fc" />
        </linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset=".5" stopColor="#a5f3fc" />
          <stop offset="1" stopColor="#8bc34a" />
        </linearGradient>
        <radialGradient id={`${id}glow`}>
          <stop offset="0" stopColor="#22d3ee" stopOpacity=".4" />
          <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="34" r="30" fill={`url(#${id}glow)`} />
      <g className="rb-float">
        <g className="rb-wl">
          <path d={FEATHER} transform="translate(-3 20) scale(.733)" fill={`url(#${id}w)`} stroke="#38bdf8" strokeWidth="1.1" strokeLinejoin="round" />
        </g>
        <g className="rb-wr">
          <path d={FEATHER} transform="translate(67 20) scale(-.733 .733)" fill={`url(#${id}w)`} stroke="#38bdf8" strokeWidth="1.1" strokeLinejoin="round" />
        </g>
        <g className="rb-halo">
          <ellipse cx="32" cy="10" rx="9" ry="2.6" fill="none" stroke={`url(#${id}h)`} strokeWidth="2.1" />
        </g>
        <circle cx="32" cy="35" r="19" fill={`url(#${id}g)`} />
        <ellipse cx="32" cy="36" rx="14.5" ry="12.5" fill="#f0fdff" />
        <ellipse cx="25.5" cy="27.5" rx="4" ry="1.6" fill="#fff" opacity=".45" />
        <circle className="rb-cheek" cx="23" cy="39.5" r="2.1" fill="#fb7185" opacity=".55" />
        <circle className="rb-cheek" cx="41" cy="39.5" r="2.1" fill="#fb7185" opacity=".55" />
        {happy ? (
          <g fill="none" stroke="#0b1b3a" strokeWidth="1.8" strokeLinecap="round">
            <path d="M24.6 35q2.4-3 4.8 0" />
            <path d="M34.6 35q2.4-3 4.8 0" />
          </g>
        ) : (
          <g className="rb-pupils">
            <g className="rb-eye">
              <ellipse cx="27" cy="34.5" rx="2.4" ry="3" fill="#0b1b3a" />
              <circle cx="27.8" cy="33.4" r=".9" fill="#fff" />
            </g>
            <g className="rb-eye">
              <ellipse cx="37" cy="34.5" rx="2.4" ry="3" fill="#0b1b3a" />
              <circle cx="37.8" cy="33.4" r=".9" fill="#fff" />
            </g>
          </g>
        )}
        {mood === "oops" && (
          <g fill="none" stroke="#0b1b3a" strokeWidth="1.3" strokeLinecap="round">
            <path d="M24.6 30.3l3.8-1.3" />
            <path d="M39.4 30.3l-3.8-1.3" />
          </g>
        )}
        {mood === "thinking" ? (
          <ellipse cx="32" cy="41.2" rx="1.5" ry="1.8" fill="#0b1b3a" />
        ) : mood === "oops" ? (
          <path d="M28.6 41.6q1.7-1.3 3.4 0t3.4 0" fill="none" stroke="#0b1b3a" strokeWidth="1.4" strokeLinecap="round" />
        ) : happy ? (
          <path d="M27.6 39.4q4.4 5.4 8.8 0z" fill="#0b1b3a" stroke="#0b1b3a" strokeWidth="1.1" strokeLinejoin="round" />
        ) : (
          <path d="M29 40.3q3 2.8 6 0" fill="none" stroke="#0b1b3a" strokeWidth="1.6" strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}
