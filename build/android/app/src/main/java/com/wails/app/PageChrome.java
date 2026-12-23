package com.wails.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.graphics.Bitmap;
import android.net.Uri;
import android.util.Log;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import java.util.ArrayList;
import java.util.List;

final class PageChrome extends WebChromeClient {
    static ValueCallback<Uri[]> files;

    @Override public boolean onConsoleMessage(ConsoleMessage message) {
        if (BuildConfig.DEBUG) Log.d("WailscordPage", message.messageLevel() + " " + message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
        return true;
    }

    @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (files != null) files.onReceiveValue(null);
        files = null;
        MainActivity activity = WailscordHost.activity();
        if (activity == null) return false;
        try {
            activity.askFiles(params);
        } catch (ActivityNotFoundException e) {
            return false;
        }
        files = callback;
        return true;
    }

    @Override public void onPermissionRequest(PermissionRequest request) {
        List<String> needed = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needed.add(Manifest.permission.RECORD_AUDIO);
            else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needed.add(Manifest.permission.CAMERA);
            else needed.add(null);
        }
        String origin = request.getOrigin().getScheme() + "://" + request.getOrigin().getAuthority();
        if (!WailscordHost.ORIGIN.equals(origin) || needed.contains(null)) {
            request.deny();
            return;
        }
        WailscordHost.run(() -> {
            boolean granted = WailscordHost.allow(needed.toArray(new String[0]));
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                if (granted) request.grant(request.getResources());
                else request.deny();
            });
        });
    }

    @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }

    @Override public void onShowCustomView(View view, CustomViewCallback callback) {
        MainActivity activity = WailscordHost.activity();
        if (activity == null) callback.onCustomViewHidden();
        else activity.showFullscreen(view, callback);
    }

    @Override public void onHideCustomView() {
        MainActivity activity = WailscordHost.activity();
        if (activity != null) activity.hideFullscreen();
    }
}
