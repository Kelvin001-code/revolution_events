const particleCount = {
  none: 0,
  snow: 26,
  sparkles: 18,
  fireworks: 9,
  lanterns: 8,
  hearts: 14,
}

const animationDuration = {
  snow: (index) => 5 + (index % 4),
  sparkles: (index) => 2.2 + (index % 4) * 0.4,
  fireworks: (index) => 2.6 + (index % 4) * 0.45,
  lanterns: (index) => 4 + (index % 4) * 0.7,
  hearts: (index) => 2.7 + (index % 4) * 0.45,
}

export default function SeasonalDecorations({ animation = 'none' }) {
  const count = particleCount[animation] || 0
  if (!count) return null

  return (
    <div className="seasonal-decorations" data-animation={animation} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <span
          key={`${animation}-${index}`}
          style={{
            left: `${(index * 37 + 8) % 94}%`,
            top: `${animation === 'fireworks' ? 8 + ((index * 19 + 5) % 46) : (index * 23 + 5) % 72}%`,
            animationDelay: `${-((index * 1.7) % 8)}s`,
            animationDuration: `${animationDuration[animation](index)}s`,
          }}
        />
      ))}
    </div>
  )
}
