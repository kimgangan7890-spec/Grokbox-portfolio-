package com.ilmoa.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(com.ilmoa.app.departure.DeparturePlugin.class);
        registerPlugin(com.ilmoa.app.design.DesignFilesPlugin.class);
        registerPlugin(com.ilmoa.app.intake.ShareIntakePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
