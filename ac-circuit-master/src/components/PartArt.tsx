import type { PartId } from '../lib/conceptGraph';

/**
 * 부품 도감의 "실물 생김새" 그림. 사진 대신 단순한 SVG 로 그려서 어두운 배경에서도 잘 보이게 했다.
 * 모두 viewBox 0 0 160 80 기준.
 */
export function PartArt({ part }: { part: PartId }) {
  switch (part) {
    case 'R':
      // 축형 저항 4.7 kΩ ±5% — 노랑·보라·빨강·금
      return (
        <svg viewBox="0 0 160 80" className="part-art" role="img" aria-label="색띠가 있는 축형 저항">
          <line x1={4} y1={40} x2={156} y2={40} className="pa-lead" />
          <rect x={44} y={26} width={72} height={28} rx={13} fill="#d9c49a" stroke="#8a7650" />
          <rect x={56} y={26} width={7} height={28} fill="#facc15" />
          <rect x={69} y={26} width={7} height={28} fill="#8b5cf6" />
          <rect x={82} y={26} width={7} height={28} fill="#dc2626" />
          <rect x={101} y={26} width={6} height={28} fill="#d4a017" />
          <rect x={48} y={30} width={64} height={5} rx={2.5} fill="#fff" opacity={0.25} />
        </svg>
      );
    case 'L':
      // 드럼형 코일: 페라이트 심 + 구리선 감기
      return (
        <svg viewBox="0 0 160 80" className="part-art" role="img" aria-label="구리선을 감은 인덕터 코일">
          <path d="M30 62 V70 M130 62 V70" className="pa-lead" />
          <rect x={34} y={14} width={8} height={52} rx={2} fill="#3f3f46" />
          <rect x={118} y={14} width={8} height={52} rx={2} fill="#3f3f46" />
          <rect x={42} y={22} width={76} height={36} fill="#52525b" />
          {Array.from({ length: 13 }, (_, i) => (
            <path
              key={i}
              d={`M${45 + i * 5.6} 21 q3 19 0 38`}
              stroke="#d97706"
              strokeWidth={4.2}
              fill="none"
              strokeLinecap="round"
            />
          ))}
          <path d="M42 30 H118" stroke="#fff" strokeOpacity={0.18} strokeWidth={3} />
          <path d="M44 58 Q36 64 30 62 M116 58 Q124 64 130 62" stroke="#d97706" strokeWidth={2} fill="none" />
        </svg>
      );
    case 'C':
      // 왼쪽: 전해 콘덴서(극성 있음) · 오른쪽: 세라믹 콘덴서 "104"
      return (
        <svg viewBox="0 0 160 80" className="part-art" role="img" aria-label="전해 콘덴서와 세라믹 콘덴서">
          <path d="M40 64 V78 M54 64 V74" className="pa-lead" />
          <rect x={30} y={6} width={34} height={58} rx={5} fill="#1d4ed8" />
          <rect x={52} y={6} width={9} height={58} fill="#cbd5e1" />
          <text x={56.5} y={22} className="pa-mark" fill="#1e3a8a">−</text>
          <text x={56.5} y={40} className="pa-mark" fill="#1e3a8a">−</text>
          <ellipse cx={47} cy={8} rx={17} ry={3} fill="#94a3b8" />
          <text x={43} y={76} className="pa-small">+</text>
          <path d="M112 50 V78 M128 50 V78" className="pa-lead" />
          <ellipse cx={120} cy={34} rx={22} ry={20} fill="#c2410c" stroke="#7c2d12" />
          <text x={120} y={39} className="pa-mark" fill="#fde68a">104</text>
        </svg>
      );
    case 'AC':
      // 벽 콘센트 (한국 220 V · 60 Hz)
      return (
        <svg viewBox="0 0 160 80" className="part-art" role="img" aria-label="벽 콘센트">
          <rect x={44} y={4} width={72} height={72} rx={10} fill="#e5e7eb" stroke="#9ca3af" />
          <circle cx={80} cy={40} r={26} fill="#f9fafb" stroke="#9ca3af" />
          <circle cx={70} cy={40} r={4.2} fill="#374151" />
          <circle cx={90} cy={40} r={4.2} fill="#374151" />
          <rect x={77} y={15} width={6} height={4} rx={1} fill="#9ca3af" />
          <rect x={77} y={61} width={6} height={4} rx={1} fill="#9ca3af" />
        </svg>
      );
    case 'DC':
      // AA 건전지
      return (
        <svg viewBox="0 0 160 80" className="part-art" role="img" aria-label="AA 건전지">
          <rect x={26} y={24} width={100} height={32} rx={4} fill="#111827" stroke="#4b5563" />
          <rect x={92} y={24} width={34} height={32} fill="#ca8a04" />
          <rect x={126} y={33} width={7} height={14} rx={2} fill="#9ca3af" />
          <text x={52} y={45} className="pa-mark" fill="#e5e7eb">1.5V</text>
          <text x={110} y={45} className="pa-mark" fill="#111827">+</text>
          <rect x={28} y={27} width={96} height={4} rx={2} fill="#fff" opacity={0.18} />
        </svg>
      );
  }
}
