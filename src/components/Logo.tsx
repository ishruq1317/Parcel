/** The mark: an irregular four-sided plot with one corner drawn as a dot, as if the boundary is being traced. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <path d="M7 9 25 5l2 18L9 27Z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx="7" cy="9" r="3.8" fill="var(--clay)" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-[1.35rem] leading-none font-extrabold tracking-[-0.045em] ${className ?? ''}`}>
      <Mark className="size-7" />
      parcela
    </span>
  )
}
