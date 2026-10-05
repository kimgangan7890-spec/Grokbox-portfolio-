/**
 * 기준 원 — 원점에서 크기(반지름)만큼 떨어진 희미한 점선 원.
 * 복소평면·임피던스 삼각형에서 "각도는 이 원 위의 위치, 크기는 반지름"이라는 걸 보여 준다.
 * (호도법 탭의 단위원과 같은 역할)
 * cls 를 주면 그 벡터와 같은 색(.vec.va 등)으로, 없으면 회색으로 그린다.
 */
export function RefCircle({ cx, cy, r, cls }: { cx: number; cy: number; r: number; cls?: string }) {
  if (!(r > 0.5)) return null;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      className={cls ? `vec ${cls}` : undefined}
      fill="none"
      stroke={cls ? undefined : 'var(--text-dim)'}
      style={{ strokeWidth: 1.2, strokeDasharray: '4 4', opacity: cls ? 0.35 : 0.45 }}
      pointerEvents="none"
    />
  );
}
