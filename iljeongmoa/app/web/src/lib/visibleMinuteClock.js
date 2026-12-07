/** 보이는 동안 분 경계에 갱신하고 복귀 즉시 현재 시각을 다시 읽는다. */
export function connectVisibleMinuteClock(doc, win, onTick, now = Date.now) {
  let timer;
  const stop = () => { clearTimeout(timer); };
  const tick = () => {
    stop();
    if (doc.visibilityState === "hidden") return;
    const current = now();
    onTick(new Date(current));
    timer = setTimeout(tick, 60000 - (current % 60000));
  };
  const visibility = () => doc.visibilityState === "hidden" ? stop() : tick();
  doc.addEventListener("visibilitychange", visibility);
  win.addEventListener("focus", tick);
  win.addEventListener("pageshow", tick);
  win.addEventListener("pagehide", stop);
  visibility();
  return () => {
    stop();
    doc.removeEventListener("visibilitychange", visibility);
    win.removeEventListener("focus", tick);
    win.removeEventListener("pageshow", tick);
    win.removeEventListener("pagehide", stop);
  };
}
