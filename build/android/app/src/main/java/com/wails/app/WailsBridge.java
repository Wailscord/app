package com.wails.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Point;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Display;
import android.view.WindowManager;

import org.json.JSONException;
import org.json.JSONObject;

public final class WailsBridge {
    private static final String TAG = "WailsBridge";

    static {
        System.loadLibrary("wails");
    }

    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());

    private static native void nativeInit(WailsBridge bridge);
    private static native void nativeOnStart();
    private static native void nativeOnResume();
    private static native void nativeOnPause();
    private static native void nativeOnStop();
    private static native void nativeOnLowMemory();
    private static native void nativeOnPageFinished(String url);
    private static native byte[] nativeServeAsset(String path, String method, String headers);
    private static native String nativeHandleMessage(String message);
    private static native String nativeHandleRuntimeCall(String payload);
    private static native void nativeDialogCallback(int callbackID, int buttonIndex);
    private static native void nativeFilePickerDone(int callbackID);
    private static native void nativeMainThreadCallback(int callbackID);
    private static native void nativeEmitSystemEvent(String name, String json);

    WailsBridge(Context context) {
        this.context = context;
    }

    void start() { nativeInit(this); }

    void onStart() { nativeOnStart(); }
    void onResume() { nativeOnResume(); }
    void onPause() { nativeOnPause(); }
    void onStop() { nativeOnStop(); }
    void onLowMemory() { nativeOnLowMemory(); }
    void onPageFinished(String url) { nativeOnPageFinished(url); }

    void onThemeChanged() {
        try {
            nativeEmitSystemEvent("android:ThemeChanged", new JSONObject().put("isDarkMode", isDarkMode()).toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    byte[] eventPayload(String path) { return nativeServeAsset(path, "GET", "{}"); }

    void message(String message) { nativeHandleMessage(message); }

    String runtimeCall(String payload) { return nativeHandleRuntimeCall(payload); }

    public void executeJavaScript(final String script) {
        main.post(() -> WailscordHost.evaluate(script, null));
    }

    public String getScreenInfoJson() {
        try {
            Point size = new Point();
            WindowManager windows = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
            Display display = windows.getDefaultDisplay();
            display.getRealSize(size);
            return new JSONObject().put("widthPx", size.x).put("heightPx", size.y)
                    .put("density", context.getResources().getDisplayMetrics().density)
                    .put("insetTop", 0).put("insetBottom", 0).put("insetLeft", 0).put("insetRight", 0).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    public String getDeviceInfoJson() {
        try {
            return new JSONObject().put("model", Build.MODEL).put("version", Build.VERSION.RELEASE)
                    .put("sdkInt", Build.VERSION.SDK_INT).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    public boolean isDarkMode() {
        int mode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    public boolean isMainThread() { return Looper.myLooper() == Looper.getMainLooper(); }

    public void runOnMainThread(final int callbackID) { main.post(() -> nativeMainThreadCallback(callbackID)); }

    public void setClipboardText(String text) {
        clipboard().setPrimaryClip(ClipData.newPlainText("Wailscord", text));
    }

    public String getClipboardText() {
        ClipData clip = clipboard().getPrimaryClip();
        if (clip == null || clip.getItemCount() == 0) return "";
        CharSequence text = clip.getItemAt(0).coerceToText(context);
        return text == null ? "" : text.toString();
    }

    private ClipboardManager clipboard() {
        return (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
    }

    public void showMessageDialog(final int callbackID, final String options) {
        Log.w(TAG, "dialog: " + options);
        nativeDialogCallback(callbackID, -1);
    }

    public void showFilePicker(final int callbackID, final String options) { nativeFilePickerDone(callbackID); }
}
