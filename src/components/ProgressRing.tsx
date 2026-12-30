import type { ProgressValue } from '../types/document';

interface ProgressRingProps {
  value: ProgressValue;
  size?: number;
  className?: string;
}

export function ProgressRing({ value, size = 14, className = '' }: ProgressRingProps) {
  const stroke = 2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - value / 100);

  return (
    <span
      className={`inline-flex items-center shrink-0 ${className}`}
      title={`进度 ${value}%`}
      aria-label={`进度 ${value}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth={stroke}
        />
        {value > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={stroke}
            strokeDasharray={c}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        )}
      </svg>
    </span>
  );
}
