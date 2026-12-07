package com.ilmoa.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean restoredInitialIntent;
    private int initialIntentIdentity;

    public boolean isRestoredInitialIntent(android.content.Intent intent) {
        return restoredInitialIntent && System.identityHashCode(intent) == initialIntentIdentity;
    }

    @Override public void onCreate(android.os.Bundle savedInstanceState) {
        restoredInitialIntent = savedInstanceState != null;
        initialIntentIdentity = System.identityHashCode(getIntent());
        // P0-0 L-1 (PRD_v3 17.4, REMOVE-1·3): DeparturePlugin·ShareIntakePlugin 등록을 뺐다(소스 삭제는 L-4).
        registerPlugin(com.ilmoa.app.design.DesignFilesPlugin.class);
        registerPlugin(com.ilmoa.app.widget.ScheduleWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        // P0-0 L-2·L-3 (18.1): 예약된 출발 알람·알림·파일 정리, 홈 화면 출발 위젯을 지원 종료 화면으로 갱신.
        com.ilmoa.app.departure.DepartureCleanup.INSTANCE.run(getApplicationContext());
        // P0-8 (12.6): 앱 열 때 일정 위젯을 현재 스냅샷 파일로 다시 그린다. 실패해도 앱은 계속 뜬다.
        try { com.ilmoa.app.widget.ScheduleWidget.Companion.update(getApplicationContext()); } catch (Exception ignored) { }
    }
}
