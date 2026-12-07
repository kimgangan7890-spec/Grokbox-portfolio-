// WP-10 실패 화면. 다음 성공 쓰기 때 사라진다(App의 nextWallpaperNotice).
export default function WallpaperNotice({ notice, busy = false, onRetry }) {
  if (!notice) return null;
  return (
    <div className="banner warn" role="alert" data-testid="wallpaper-not-applied" data-privacy={notice.privacy ? "1" : undefined}>
      <span>{notice.message}</span>{" "}
      <button className="small" disabled={busy} onClick={onRetry}>{busy ? "다시 쓰는 중" : "다시 시도"}</button>
    </div>
  );
}
