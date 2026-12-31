import { Braces, PanelsTopLeft } from "lucide-react";

export function FrameworkIcon({ index }: { index: number }) {
  if (index === 0)
    return (
      <svg
        viewBox="-12 -12 24 24"
        width="19"
        height="19"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        aria-hidden
      >
        {[0, 60, 120].map((angle) => (
          <ellipse
            key={angle}
            rx="11"
            ry="4.2"
            transform={"rotate(" + angle + ")"}
          />
        ))}
        <circle r="1.6" fill="currentColor" />
      </svg>
    );
  if (index === 1)
    return (
      <svg
        viewBox="0 0 20 20"
        width="17"
        height="17"
        aria-hidden
        fill="currentColor"
      >
        <circle
          cx="10"
          cy="10"
          r="9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M5 15V5h1.6l10 13-2 .3-8-10.5V15zM13 5h1.6v7L13 10z" />
      </svg>
    );
  return index === 2 ? <Braces size={18} /> : <PanelsTopLeft size={17} />;
}

const wires = [
  "M67 98 L152 98 Q162 98 173 104 L245 142",
  "M486 77 H419 Q409 77 398 83 L325 122",
  "M480 244 H421 Q409 244 401 240 L333 206",
  "M80 264 H139 Q149 264 161 258 L228 225",
];
const nodes = [
  [67, 98],
  [486, 77],
  [480, 244],
  [80, 264],
];

export function FlowGraphic({
  labels,
  index,
  select,
}: {
  labels: string[];
  index: number;
  select: (i: number) => void;
}) {
  return (
    <div className="dev-art" role="group" aria-label="选择接入框架">
      <svg viewBox="0 0 560 350" fill="none" aria-hidden>
        <defs>
          <linearGradient id="dev-top" x2=".75" y2="1">
            <stop stopColor="#bacAe7" stopOpacity=".55" />
            <stop offset=".5" stopColor="#495975" stopOpacity=".88" />
            <stop offset="1" stopColor="#495975" stopOpacity=".4" />
          </linearGradient>
          <linearGradient id="dev-side">
            <stop stopColor="#495975" />
            <stop offset=".45" stopColor="#b9c8e6" />
            <stop offset=".53" stopColor="#495975" />
            <stop offset="1" stopColor="#bacAe7" stopOpacity=".45" />
          </linearGradient>
          <linearGradient id="dev-edge" x2="1" y2=".3">
            <stop stopColor="#495975" />
            <stop offset=".45" stopColor="#edf2ff" />
            <stop offset="1" stopColor="#bacAe7" stopOpacity=".55" />
          </linearGradient>
          <pattern
            id="dev-lines"
            width="24"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="m0 0 24 12m0-12L0 12"
              stroke="#bacAe7"
              strokeOpacity=".2"
              strokeWidth=".65"
            />
          </pattern>
          <path
            id="dev-plate"
            d="M260 61Q280 51 300 61L406 114Q426 124 406 134L300 187Q280 197 260 187L154 134Q134 124 154 114Z"
          />
          <path
            id="dev-depth"
            d="M144 124V133Q144 139 154 144L260 197Q280 207 300 197L406 144Q416 139 416 133V124L280 186Z"
            fill="url(#dev-side)"
            stroke="#b9c8e6"
            strokeWidth=".6"
          />
        </defs>
        <g stroke="#b9c8e6" opacity=".23" strokeDasharray="3 6">
          <path d="M44 153 280 35 516 153M44 200 280 318 516 200M280 4V346M66 66 512 289M62 284 512 59" />
        </g>
        {wires.map((d, i) => (
          <g key={d} className={i === index ? "is-live" : ""}>
            <path d={d} stroke="#b9c8e6" opacity=".45" />
            <path
              className="dev-pulse"
              d={d}
              pathLength="100"
              stroke="#edf2ff"
              strokeDasharray="12 88"
              strokeLinecap="round"
              strokeWidth="2"
            />
          </g>
        ))}
        <g className="dev-stack">
          {[100, 51, 0].map((y, i) => (
            <g key={y} transform={"translate(0 " + y + ")"}>
              <g className={"layer layer-" + i}>
                <use href="#dev-depth" opacity={i === 2 ? 1 : 0.56} />
                <use href="#dev-plate" fill="#101114" />
                <use
                  href="#dev-plate"
                  fill="url(#dev-top)"
                  fillOpacity={i === 2 ? 1 : 0.44}
                  stroke="url(#dev-edge)"
                  strokeWidth="1.3"
                />
                {i !== 2 && <use href="#dev-plate" fill="url(#dev-lines)" />}
                <use
                  href="#dev-plate"
                  transform="translate(28 12.4) scale(.9)"
                  stroke="#edf2ff"
                  strokeOpacity=".26"
                />
                {i === 2 && (
                  <image
                    href="/takeflow-logo.svg"
                    width="160"
                    height="160"
                    transform="matrix(.84 .42 -.84 .42 280 58)"
                  />
                )}
              </g>
            </g>
          ))}
        </g>
      </svg>
      {nodes.map(([x, y], i) => (
        <button
          key={labels[i]}
          type="button"
          aria-label={"切换至 " + labels[i]}
          aria-pressed={index === i}
          style={{ left: x / 5.6 + "%", top: y / 3.5 + "%" }}
          onClick={() => select(i)}
        >
          <FrameworkIcon index={i} />
          <span>{labels[i]}</span>
        </button>
      ))}
    </div>
  );
}
