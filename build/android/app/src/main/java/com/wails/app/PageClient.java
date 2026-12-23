package com.wails.app;

import android.net.Uri;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.util.Collections;

final class PageClient extends WebViewClient {
    private static final String EVENTS = "/wails/eventpayload/";

    private static boolean ours(Uri uri) {
        return WailscordHost.ORIGIN.equals(uri.getScheme() + "://" + uri.getAuthority());
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!ours(uri)) return Requests.permitted(uri) ? null : HostResponse.empty(403, "Forbidden");
        String path = uri.getPath() == null ? "/" : uri.getPath();
        if (!path.startsWith("/wails/")) return HostResponse.open(request);
        byte[] event = path.startsWith(EVENTS) && "GET".equals(request.getMethod()) ? WailscordHost.bridge().eventPayload(path) : null;
        if (event == null || event.length == 0) return HostResponse.empty(404, "Not Found");
        return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(event));
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!request.isForMainFrame()) return !Requests.permitted(uri);
        if (ours(uri)) return false;
        if (request.hasGesture()) {
            try {
                WailscordHost.openURL(uri.toString());
            } catch (RuntimeException e) {
                Log.w("Wailscord", "blocked a navigation: " + e.getMessage());
            }
        }
        return true;
    }

    @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
        Guest.closeAll();
        WailscordHost.event(new org.json.JSONObject(Collections.singletonMap("type", "page")));
    }

    @Override public void onPageFinished(WebView view, String url) { WailscordHost.bridge().onPageFinished(url); }

    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        MainActivity activity = WailscordHost.activity();
        WailscordHost.discard(view);
        if (activity != null) activity.recreate();
        return true;
    }
}
