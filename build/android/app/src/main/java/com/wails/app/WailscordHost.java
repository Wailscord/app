package com.wails.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.LocaleList;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.content.ContextCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

final class WailscordHost {
    static final String ORIGIN = "https://wails.localhost";
    private static final String TAG = "Wailscord";
    private static final Set<String> ORIGINS = Collections.singleton(ORIGIN);
    private static final List<String> SCHEMES = Arrays.asList("http", "https", "mailto", "tel", "spotify", "steam", "whatsapp", "tg");
    private static final String BRIDGE = "(()=>{const port=window.wailscordPort;if(!port||window!==top)return;"
            + "port.onmessage=e=>{const i=e.data.indexOf('\\n');window._wailsAndroidCallback?.(e.data.slice(0,i),e.data.slice(i+1),null)};"
            + "window.wails={platform:()=>'android',invoke(m){port.postMessage('message\\n'+m)},"
            + "invokeAsync(id,p){port.postMessage('call\\n'+id+'\\n'+p)},theme(c,l){port.postMessage('theme\\n'+c+'\\n'+(l?1:0))}}})()";

    private static final String FAILED_CALL = "{\"error\":\"Binding call failed: Bound method returned an error: ";

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final ExecutorService calls = Executors.newCachedThreadPool();

    private static Context app;
    private static WailsBridge bridge;
    private static FrameLayout stage;
    private static WebView web;
    private static MainActivity activity;
    private static boolean loaded;
    private static volatile boolean foreground;
    private static Secrets secrets;
    private static Notifications notifications;

    static volatile CompletableFuture<Uri> document;
    static volatile CompletableFuture<Boolean> permissions;

    private WailscordHost() {}

    private static native boolean nativeAttach();
    private static native void nativeEvent(byte[] event);
    static native long nativeOpen(byte[] request);
    static native byte[] nativeHead(long id);
    static native int nativeRead(long id, byte[] out, int offset, int length);
    static native void nativeClose(long id);

    static View attach(MainActivity next) {
        activity = next;
        init(next);
        ((MutableContextWrapper) stage.getContext()).setBaseContext(next);
        if (web == null) load();
        return stage;
    }

    static void init(Context context) {
        if (app != null) return;
        app = context.getApplicationContext();
        bridge = new WailsBridge(app);
        secrets = new Secrets(app);
        notifications = new Notifications(app);
        if (!nativeAttach()) throw new IllegalStateException("the native library does not match this app");
        Network.start(app);
        bridge.start();
        stage = new FrameLayout(new MutableContextWrapper(app));
        stage.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop) stage.post(Guest::placeAll);
        });
        Device.watch(app);
        Push.requestToken();
    }

    private static void load() {
        if (!loaded) Guest.start();
        loaded = true;
        web = createWebView(stage.getContext());
        stage.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(ORIGIN + "/");
    }

    static void detach(MainActivity old) {
        if (activity != old) return;
        activity = null;
        ((MutableContextWrapper) stage.getContext()).setBaseContext(app);
    }

    static void discard(WebView dead) {
        if (web == dead) web = null;
        Guest.closeAll();
        stage.removeView(dead);
        dead.destroy();
    }

    static WailsBridge bridge() { return bridge; }

    static MainActivity activity() { return activity; }

    static boolean foreground() { return foreground; }

    static void setForeground(boolean value) {
        foreground = value;
        if (value) notifications.stopRings();
        Device.active(value);
    }

    static void pushToken(String token) {
        main.post(() -> {
            if (app == null) return;
            try {
                event(new JSONObject().put("type", "pushToken").put("token", token));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    static FrameLayout stage() { return stage; }

    static void evaluate(String script, ValueCallback<String> result) {
        if (web != null) web.evaluateJavascript(script, result);
    }

    static boolean supported(Context context) {
        android.content.pm.PackageInfo current = WebViewCompat.getCurrentWebViewPackage(context);
        try {
            if (current == null || Integer.parseInt(current.versionName.split("\\.")[0]) < 126) return false;
        } catch (NumberFormatException e) {
            Log.w(TAG, "unknown WebView version " + current.versionName);
        }
        return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private static WebView createWebView(Context context) {
        WebView view = new WebView(context);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebViewCompat.addWebMessageListener(view, "wailscordPort", ORIGINS, (source, message, origin, mainFrame, reply) -> {
            String data = message.getData();
            if (mainFrame && ORIGIN.equals(origin.toString()) && data != null) receive(data, reply);
        });
        WebViewCompat.addDocumentStartJavaScript(view, BRIDGE, ORIGINS);
        view.setBackgroundColor(context.getColor(R.color.background));
        view.setWebViewClient(new PageClient());
        view.setWebChromeClient(new PageChrome());
        return view;
    }

    private static void receive(String data, JavaScriptReplyProxy reply) {
        int first = data.indexOf('\n'), second = data.indexOf('\n', first + 1);
        switch (data.substring(0, first)) {
            case "message":
                calls.execute(() -> bridge.message(data.substring(first + 1)));
                break;
            case "call":
                calls.execute(() -> {
                    String result = data.substring(first + 1, second) + '\n' + runtimeCall(data.substring(second + 1));
                    main.post(() -> reply.postMessage(result));
                });
                break;
            case "theme":
                if (activity != null) activity.setBars(data.substring(first + 1, second), data.endsWith("1"));
                break;
        }
    }

    private static String runtimeCall(String payload) {
        if (!payload.startsWith("{\"object\":9,")) {
            String answer = bridge.runtimeCall(payload);
            return answer.startsWith(FAILED_CALL) ? "{\"error\":\"" + answer.substring(FAILED_CALL.length()) : answer;
        }
        try {
            openURL(new JSONObject(payload).getJSONObject("args").getString("url"));
            return "{\"ok\":true,\"data\":null}";
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    static void openURL(String url) {
        Uri uri = Uri.parse(url).normalizeScheme();
        if (!SCHEMES.contains(uri.getScheme())) throw new IllegalArgumentException("unsupported link");
        Intent open = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            app.startActivity(open);
        } catch (ActivityNotFoundException e) {
            throw new IllegalStateException("no app can open this link");
        }
    }

    static void event(JSONObject event) { nativeEvent(event.toString().getBytes(StandardCharsets.UTF_8)); }

    static void opened(Intent intent) {
        try {
            JSONObject tap = Notifications.tapped(intent);
            if (tap != null) event(tap);
            else if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
                event(new JSONObject().put("type", "link").put("url", intent.getDataString()));
            }
        } catch (JSONException e) {
            Log.w(TAG, "ignored a malformed intent");
        }
    }

    static boolean allow(String... wanted) {
        synchronized (calls) {
            String[] missing = Arrays.stream(wanted).filter(name -> app.checkSelfPermission(name) != PackageManager.PERMISSION_GRANTED).toArray(String[]::new);
            if (missing.length == 0) return true;
            CompletableFuture<Boolean> answer = new CompletableFuture<>();
            permissions = answer;
            main.post(() -> {
                if (activity == null) answer.complete(false);
                else activity.askPermissions(missing);
            });
            return answer.join();
        }
    }

    static void run(Runnable task) { calls.execute(task); }

    private static <T> T onMain(Callable<T> task) throws Exception {
        FutureTask<T> future = new FutureTask<>(task);
        main.post(future);
        try {
            return future.get();
        } catch (ExecutionException e) {
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        }
    }

    @SuppressWarnings("unused")
    static byte[] call(String method, byte[] arg) {
        JSONObject out;
        try {
            out = dispatch(method, new JSONObject(new String(arg, StandardCharsets.UTF_8)));
        } catch (Exception e) {
            String message = e.getMessage();
            out = new JSONObject(Collections.singletonMap("error", message == null ? e.getClass().getSimpleName() : message));
        }
        return out.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static JSONObject dispatch(String method, JSONObject in) throws Exception {
        JSONObject out = new JSONObject();
        switch (method) {
            case "device": return device();
            case "secretGet": {
                String value = secrets.get(in.getString("key"));
                return value == null ? out : out.put("found", true).put("value", value);
            }
            case "secretSet": secrets.set(in.getString("key"), in.getString("value")); return out;
            case "secretDelete": secrets.delete(in.getString("key")); return out;
            case "openURL": openURL(in.getString("url")); return out;
            case "createDocument": return out.put("uri", createDocument(in.getString("name"), in.getString("mime")));
            case "chooseFolder": return out.put("uri", chooseFolder());
            case "createInFolder": return out.put("uri", createInFolder(Uri.parse(in.getString("folder")), in.getString("name"), in.getString("mime")));
            case "writeDocument": writeDocument(Uri.parse(in.getString("uri")), in.getString("path")); return out;
            case "deleteDocument": DocumentsContract.deleteDocument(app.getContentResolver(), Uri.parse(in.getString("uri"))); return out;
            case "notify": notifications.show(in); return out;
            case "cancelNotification": notifications.cancel(in.optString("id")); return out;
            case "conversations": return out.put("threads", notifications.conversations());
            case "endReply": notifications.endReply(in.getString("thread"), in.getBoolean("sent")); return out;
            case "cancelConversation": notifications.cancelConversation(in.getString("thread")); return out;
            case "notificationsAllowed": {
                boolean ask = in.optBoolean("ask") && Build.VERSION.SDK_INT >= 33;
                if (ask && in.optBoolean("once")) ask = foreground && !notifications.allowed() && new PushStore(app).firstQuestion();
                if (ask) allow(Manifest.permission.POST_NOTIFICATIONS);
                return out.put("allowed", notifications.allowed());
            }
            case "setCall": {
                Intent service = new Intent(app, CallService.class);
                if (in.isNull("call")) app.stopService(service);
                else ContextCompat.startForegroundService(app, service.putExtra(CallService.CALL, in.getJSONObject("call").toString()));
                return out;
            }
            case "notificationSettings": Device.openNotificationSettings(activity == null ? app : activity); return out;
            case "pushSettings": new PushStore(app).saveSettings(in); return out;
            case "pushAccounts": new PushStore(app).saveAccounts(in); return out;
            case "endAction": NotificationActions.end(in.getInt("request")); return out;
            case "claimLinks": enable(".DiscordLinks", in.getBoolean("claim")); return out;
            case "guestOpen":
                onMain(() -> {
                    Guest.open(in);
                    return null;
                });
                return out;
            case "guestLayout":
                onMain(() -> {
                    Guest.layout(in);
                    return null;
                });
                return out;
            case "guestEvaluate": {
                CompletableFuture<String> answer = onMain(() -> Guest.evaluate(in.getInt("id"), in.getString("script")));
                return out.put("value", answer.get(10, TimeUnit.SECONDS));
            }
            case "guestClose":
                onMain(() -> {
                    Guest.close(in.getInt("id"));
                    return null;
                });
                return out;
            case "allowLocal": Requests.allow(in.getString("url"), in.getBoolean("allowed")); return out;
            case "blockURLs": Requests.block(in.getJSONArray("filters")); return out;
            case "networkOpen": Network.open(in); return out;
            case "networkShut": Network.shut(in.getLong("id"), in.getInt("code"), in.getString("reason")); return out;
            case "networkCancel": Network.cancel(in.getLong("id")); return out;
            case "quit": {
                onMain(() -> {
                    if (activity != null) activity.finishAndRemoveTask();
                    return null;
                });
                System.exit(0);
            }
            default: throw new IllegalArgumentException("unknown host method " + method);
        }
    }

    private static void enable(String component, boolean on) {
        int state = on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
        ComponentName name = new ComponentName(app.getPackageName(), WailscordHost.class.getPackage().getName() + component);
        app.getPackageManager().setComponentEnabledSetting(name, state, PackageManager.DONT_KILL_APP);
    }

    private static JSONObject device() throws JSONException {
        LocaleList locales = app.getResources().getConfiguration().getLocales();
        JSONArray languages = new JSONArray();
        for (int i = 0; i < locales.size(); i++) languages.put(locales.get(i).toLanguageTag());
        return new JSONObject().put("languages", languages).put("timezone", TimeZone.getDefault().getID())
                .put("osVersion", Build.VERSION.RELEASE).put("sdk", String.valueOf(Build.VERSION.SDK_INT)).put("device", Build.DEVICE).put("model", Build.MODEL)
                .put("files", app.getFilesDir().getAbsolutePath()).put("cache", app.getCacheDir().getAbsolutePath());
    }

    private static String createDocument(String name, String mime) throws Exception {
        CompletableFuture<Uri> answer = new CompletableFuture<>();
        document = answer;
        onMain(() -> {
            if (activity == null) throw new IllegalStateException("Wailscord is not open");
            activity.askDocument(name, mime);
            return null;
        });
        Uri uri = answer.join();
        return uri == null ? "" : uri.toString();
    }

    private static String chooseFolder() throws Exception {
        CompletableFuture<Uri> answer = new CompletableFuture<>();
        document = answer;
        onMain(() -> {
            if (activity == null) throw new IllegalStateException("Wailscord is not open");
            activity.askFolder();
            return null;
        });
        Uri uri = answer.join();
        if (uri == null) return "";
        app.getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        return uri.toString();
    }

    private static String createInFolder(Uri folder, String name, String mime) throws Exception {
        Uri parent = DocumentsContract.buildDocumentUriUsingTree(folder, DocumentsContract.getTreeDocumentId(folder));
        Uri created = DocumentsContract.createDocument(app.getContentResolver(), parent, mime, name);
        if (created == null) throw new IllegalStateException("the folder is not writable");
        return created.toString();
    }

    private static void writeDocument(Uri uri, String path) throws Exception {
        try (InputStream in = new FileInputStream(path); OutputStream out = app.getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IllegalStateException("the chosen file is not writable");
            byte[] buffer = new byte[64 * 1024];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        }
    }
}
