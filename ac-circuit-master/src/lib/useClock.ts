import { useEffect, useRef, useState } from 'react';

/**
 * requestAnimationFrame 기반 시뮬레이션 시계.
 * running=true 이면 매 프레임 경과 시간(초)을 speed 배로 누적한다.
 * 반환값 t 는 "시뮬레이션 경과 시간(초)".
 */
export function useClock(running: boolean, speed: number): number {
  const [t, setT] = useState(0);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!running) {
      last.current = null;
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      if (last.current == null) last.current = now;
      const dt = (now - last.current) / 1000;
      last.current = now;
      setT((prev) => prev + dt * speed);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, speed]);

  return t;
}
