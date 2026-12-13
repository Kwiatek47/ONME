import { useId } from "react";

// Keep the same body, shoulder line and neckline for all three cuts.
export function CutGuide({ index }: { index: number }) {
  const id = useId();
  const [neck, sleeve, arm, waist, hem, length] = [
    [29, 40, 25, 20, 22, 89],
    [32, 44, 28, 26, 27, 94],
    [37, 49, 32, 33, 34, 101],
  ][index];
  return (
    <svg
      className="cutGuide"
      aria-hidden="true"
      viewBox="-58 0 116 116"
      fill="none"
    >
      <defs>
        <linearGradient id={id} x1="0%" x2="100%">
          <stop stopColor="#cfd2da" />
          <stop offset=".23" stopColor="#fff" />
          <stop offset=".62" stopColor="#fbfbfd" />
          <stop offset="1" stopColor="#d2d6dd" />
        </linearGradient>
      </defs>
      <path
        d="M-10 2 L-10 12 L-29 21 Q-34 25 -35 42 L-43 110 H-33 L-23 51 L-19 71 L-23 111 H23 L19 71 L23 51 L33 110 H43 L35 42 Q34 25 29 21 L10 12 L10 2"
        fill="#d2d5dd"
        stroke="#a5a9b5"
        strokeWidth="1.1"
      />
      <path d="M-23 86 H23 L26 114 H-26Z" fill="#434854" />
      <path
        d={`M-11 12 Q0 25 11 12 L${neck} 20 Q${neck + 5} 22 ${sleeve} ${39 + index * 5} L${arm + 3} ${44 + index * 5} L${arm} 40 Q${waist} 66 ${hem} ${length} Q0 ${length + 3} ${-hem} ${length} Q${-waist} 66 ${-arm} 40 L${-arm - 3} ${44 + index * 5} L${-sleeve} ${39 + index * 5} Q${-neck - 5} 22 ${-neck} 20 Z`}
        fill={`url(#${id})`}
        stroke="#868c99"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path d="M-11.5 13 Q0 27 11.5 13" stroke="var(--red)" strokeWidth="3.5" />
      <path d="M9 33 h7 v4 q0 3-3.5 4 Q9 40 9 37Z" fill="var(--red)" />
      {[-1, 1].map((side) => (
        <g key={side} transform={`scale(${side} 1)`}>
          <path
            d={`M${neck - 3} 20 Q${arm - 4} 31 ${arm} 40 L${arm - 8} 50 M0 ${length - 2} Q8 ${length - 2} ${hem} ${length - 4}`}
            stroke="#bfc2ca"
          />
          <path
            d="M23 51 L19 71 L22 88"
            stroke="#8d939f"
            strokeDasharray="2 2"
          />
        </g>
      ))}
    </svg>
  );
}
