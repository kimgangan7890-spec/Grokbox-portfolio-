# Android 디버그 빌드 (T5)

상태: 이 컴퓨터에서 디버그 APK 빌드 성공. 실제 기기 설치·실행은 사용자 확인 전.

## 다시 빌드
```
cd app/web
npm run build && npx cap sync android
cd android
export JAVA_HOME=/workspace/tools/jdk-21.0.13+9 ANDROID_HOME=/workspace/tools/android/sdk
./gradlew assembleDebug
```
결과: `android/app/build/outputs/apk/debug/app-debug.apk` (복사본: `app/apk/일정모아-debug.apk`)

## 사용자가 직접 할 일
1. 폰: 설정 → 개발자 옵션 → USB 디버깅 켜기 (또는 APK 파일을 폰으로 옮겨 "출처를 알 수 없는 앱 설치" 허용 후 열기).
2. APK 설치 후 앱이 열리는지, 달력·일정 추가·수정·삭제·새로고침 후 유지가 되는지 확인.
3. 앱 ID `com.ilmoa.app`은 임시값이다. Play Console 등록 전에 사용자가 최종 결정해야 하며, 등록 후에는 바꿀 수 없다.

## 아직 안 된 것
- 서명된 릴리스 빌드(AAB)와 키스토어: Play Console 단계(T7)에서 사용자와 함께.
- Firebase 연결(`google-services.json`): T2 이후.
