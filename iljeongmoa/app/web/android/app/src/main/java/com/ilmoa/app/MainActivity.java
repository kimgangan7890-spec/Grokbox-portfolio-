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
        registerPlugin(com.ilmoa.app.departure.DeparturePlugin.class);
        registerPlugin(com.ilmoa.app.design.DesignFilesPlugin.class);
        registerPlugin(com.ilmoa.app.intake.ShareIntakePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
