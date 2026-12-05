// A stylised cadastral map: a jittered grid of plots, drawn once with a fixed seed so it never changes between renders.
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const COLS = 6
const ROWS = 8
const pts = Array.from({ length: (COLS + 1) * (ROWS + 1) }, (_, i) => {
  const c = i % (COLS + 1)
  const r = Math.floor(i / (COLS + 1))
  return [c * 100 + (rnd() - 0.5) * 46, r * 100 + (rnd() - 0.5) * 46] as const
})
const cell = (c: number, r: number) =>
  [pts[r * (COLS + 1) + c], pts[r * (COLS + 1) + c + 1], pts[(r + 1) * (COLS + 1) + c + 1], pts[(r + 1) * (COLS + 1) + c]]
    .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
    .join(' ')
const cells = Array.from({ length: COLS * ROWS }, (_, i) => cell(i % COLS, Math.floor(i / COLS)))
const featured = { c: 2, r: 3 }
const dot = pts[featured.r * (COLS + 1) + featured.c]

export function PlotPattern({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true" focusable="false">
      <g fill="none" stroke="var(--moss)" strokeWidth="1.2" strokeLinejoin="round" opacity="0.55">
        {cells.map((points) => (
          <polygon key={points} points={points} />
        ))}
      </g>
      <polygon points={cell(featured.c, featured.r)} fill="var(--moss)" fillOpacity="0.28" stroke="var(--clay)" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={dot[0]} cy={dot[1]} r="7" fill="var(--clay)" />
    </svg>
  )
}
