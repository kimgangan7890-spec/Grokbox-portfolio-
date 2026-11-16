package com.ilmoa.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(com.ilmoa.app.departure.DeparturePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
