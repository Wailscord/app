package com.wails.app;

import android.app.Application;

import com.google.firebase.FirebaseApp;

public final class WailscordApp extends Application {
    @Override public void onCreate() {
        super.onCreate();
        FirebaseApp.initializeApp(this);
    }
}
