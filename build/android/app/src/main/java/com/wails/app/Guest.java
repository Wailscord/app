package com.wails.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.webkit.Profile;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Pattern;

final class Guest {
    private static final String PROFILE = "guest";
    private static final String HANDLERS = "(()=>{const early=[];let port;const accept=e=>{if(e.source!==null||!e.ports[0])return;"
            + "e.stopImmediatePropagation();removeEventListener('message',accept,true);port=e.ports[0];for(const m of early.splice(0))port.postMessage(m)};"
            + "addEventListener('message',accept,true);"
            + "const handler={postMessage(m){m=typeof m==='string'?m:JSON.stringify(m);if(port)port.postMessage(m);else early.push(m)}};"
            + "window.webkit={messageHandlers:{activity:handler,videoEmbed:handler}}})()";
    private static final Map<Integer, Guest> open = new HashMap<>();

    private final int id;
    private final WebView view;
    private final boolean fullscreen;
    private final String only;
    private final Rule[] rules;
    private final Set<CompletableFuture<String>> waiting = new HashSet<>();
    private double left, top, width, height;
    private boolean visible, started;
    private volatile boolean closed;
    private boolean served;

    private static final class Rule {
        final Pattern url;
        final boolean block;

        Rule(JSONObject rule) throws JSONException {
            JSONObject trigger = rule.getJSONObject("trigger");
            url = Pattern.compile(trigger.getString("url-filter"), trigger.optBoolean("url-filter-is-case-sensitive") ? 0 : Pattern.CASE_INSENSITIVE);
            block = "block".equals(rule.getJSONObject("action").getString("type"));
        }
    }

    static void open(JSONObject in) throws JSONException { new Guest(in); }

    @SuppressLint("SetJavaScriptEnabled")
    private Guest(JSONObject in) throws JSONException {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) throw new IllegalStateException("Android System WebView is too old for this");
        id = in.getInt("id");
        fullscreen = in.getBoolean("fullscreen");
        only = in.getString("document");
        JSONArray list = new JSONArray(in.getString("rules"));
        rules = new Rule[list.length()];
        for (int i = 0; i < rules.length; i++) rules[i] = new Rule(list.getJSONObject(i));
        FrameLayout stage = WailscordHost.stage();
        view = new WebView(stage.getContext());
        WebViewCompat.setProfile(view, PROFILE);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        view.setBackgroundColor(0xff000000);
        view.setVisibility(View.INVISIBLE);
        view.setWebViewClient(new Client());
        view.setWebChromeClient(new Chrome());
        stage.addView(view, new FrameLayout.LayoutParams(0, 0));
        open.put(id, this);
        String base = in.getString("base");
        view.loadDataWithBaseURL(base.isEmpty() ? null : base, in.getString("html"), "text/html", "UTF-8", null);
    }

    static CompletableFuture<String> evaluate(int id, String script) {
        CompletableFuture<String> answer = new CompletableFuture<>();
        Guest guest = open.get(id);
        if (guest == null) {
            answer.completeExceptionally(new IllegalStateException("the embedded page closed"));
            return answer;
        }
        guest.waiting.add(answer);
        guest.view.evaluateJavascript(script, value -> {
            guest.waiting.remove(answer);
            answer.complete(value);
        });
        return answer;
    }

    static void layout(JSONObject in) throws JSONException {
        Guest guest = open.get(in.getInt("id"));
        if (guest == null) throw new IllegalStateException("the embedded page closed");
        guest.left = in.getDouble("left");
        guest.top = in.getDouble("top");
        guest.width = in.getDouble("width");
        guest.height = in.getDouble("height");
        guest.visible = in.getBoolean("visible");
        guest.place();
    }

    static void close(int id) {
        Guest guest = open.get(id);
        if (guest != null) guest.close();
    }

    static void placeAll() { for (Guest guest : open.values()) guest.place(); }

    static void closeAll() { for (Guest guest : open.values().toArray(new Guest[0])) guest.fail(); }

    private void place() {
        FrameLayout stage = WailscordHost.stage();
        int w = stage.getWidth(), h = stage.getHeight();
        FrameLayout.LayoutParams at = (FrameLayout.LayoutParams) view.getLayoutParams();
        int x = (int) Math.round(Math.max(0, left) * w), y = (int) Math.round(Math.max(0, top) * h);
        int right = (int) Math.round(Math.min(1, left + width) * w), bottom = (int) Math.round(Math.min(1, top + height) * h);
        if (at.leftMargin != x || at.topMargin != y || at.width != right - x || at.height != bottom - y) {
            at.leftMargin = x;
            at.topMargin = y;
            at.width = Math.max(0, right - x);
            at.height = Math.max(0, bottom - y);
            view.setLayoutParams(at);
        }
        boolean show = visible && at.width > 0 && at.height > 0;
        if (show == (view.getVisibility() == View.VISIBLE)) return;
        view.setVisibility(show ? View.VISIBLE : View.INVISIBLE);
        if (show) view.onResume();
        else view.onPause();
    }

    private void close() {
        if (closed) return;
        closed = true;
        open.remove(id);
        MainActivity activity = WailscordHost.activity();
        if (activity != null) activity.hideFullscreen();
        ViewGroup stage = (ViewGroup) view.getParent();
        if (stage != null) stage.removeView(view);
        view.stopLoading();
        view.destroy();
        for (CompletableFuture<String> answer : waiting) answer.completeExceptionally(new IllegalStateException("the embedded page closed"));
        waiting.clear();
        if (open.isEmpty()) forget();
    }

    private static void forget() {
        Profile profile = ProfileStore.getInstance().getProfile(PROFILE);
        if (profile == null) return;
        profile.getCookieManager().removeAllCookies(null);
        profile.getWebStorage().deleteAllData();
    }

    static void start() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) ProfileStore.getInstance().deleteProfile(PROFILE);
    }

    private void fail() {
        if (closed) return;
        close();
        send("failed");
    }

    private void send(String data) {
        try {
            WailscordHost.event(new JSONObject().put("type", "guest").put("guest", id).put("message", data));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void connect() {
        WebMessagePort[] ports = view.createWebMessageChannel();
        ports[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (!closed && message.getData() != null) send(message.getData());
            }
        });
        view.postWebMessage(new WebMessage("", new WebMessagePort[] {ports[1]}), Uri.EMPTY);
    }

    private boolean permitted(String url) {
        boolean blocked = false;
        for (Rule rule : rules) if (blocked != rule.block && rule.url.matcher(url).find()) blocked = rule.block;
        return !blocked && Requests.untracked(url);
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if ("data".equals(request.getUrl().getScheme()) || "blob".equals(request.getUrl().getScheme())) return null;
            if (closed || !permitted(url)) return HostResponse.empty(403, "Forbidden");
            if (!only.isEmpty() && (url.equals(only) || request.getRequestHeaders().containsKey("Upgrade-Insecure-Requests"))) {
                synchronized (Guest.this) {
                    if (served || !url.equals(only)) {
                        new Handler(Looper.getMainLooper()).post(Guest.this::fail);
                        return HostResponse.empty(403, "Forbidden");
                    }
                    served = true;
                }
            }
            return null;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }

        @Override public void onPageFinished(WebView view, String url) {
            if (closed || started) return;
            started = true;
            view.evaluateJavascript(HANDLERS, done -> {
                if (closed) return;
                connect();
                send("wrapper");
            });
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.getUrl().toString().equals(only)) fail();
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() || request.getUrl().toString().equals(only)) fail();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            fail();
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            callback.onReceiveValue(null);
            return true;
        }

        @Override public void onShowCustomView(View custom, CustomViewCallback callback) {
            MainActivity activity = WailscordHost.activity();
            if (!fullscreen || activity == null) callback.onCustomViewHidden();
            else activity.showFullscreen(custom, callback);
        }

        @Override public void onHideCustomView() {
            MainActivity activity = WailscordHost.activity();
            if (activity != null) activity.hideFullscreen();
        }
    }
}
