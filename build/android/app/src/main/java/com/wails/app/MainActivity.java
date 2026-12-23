package com.wails.app;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.util.concurrent.CompletableFuture;

public final class MainActivity extends AppCompatActivity {
    private FrameLayout root;
    private View page;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenClosed;
    private String documentMime = "*/*";

    private final ActivityResultLauncher<String[]> permissions = registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), granted -> {
        CompletableFuture<Boolean> answer = WailscordHost.permissions;
        if (answer != null) answer.complete(!granted.isEmpty() && !granted.containsValue(false));
    });
    private final ActivityResultLauncher<String> documents = registerForActivityResult(new ActivityResultContracts.CreateDocument("*/*") {
        @Override public Intent createIntent(Context context, String name) { return super.createIntent(context, name).setType(documentMime); }
    }, uri -> {
        CompletableFuture<Uri> answer = WailscordHost.document;
        if (answer != null) answer.complete(uri);
    });
    private final ActivityResultLauncher<Uri> folders = registerForActivityResult(new ActivityResultContracts.OpenDocumentTree(), uri -> {
        CompletableFuture<Uri> answer = WailscordHost.document;
        if (answer != null) answer.complete(uri);
    });
    private final ActivityResultLauncher<Intent> files = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
        ValueCallback<Uri[]> chosen = PageChrome.files;
        PageChrome.files = null;
        if (chosen != null) chosen.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData()));
    });
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root = new FrameLayout(this);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets edges = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            if (fullscreen != null) edges = Insets.NONE;
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        if (!WailscordHost.supported(this)) {
            new AlertDialog.Builder(this).setMessage(R.string.webview_outdated).setCancelable(false)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> finish()).show();
            return;
        }
        page = WailscordHost.attach(this);
        if (page.getParent() != null) ((ViewGroup) page.getParent()).removeView(page);
        root.addView(page, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { back(); }
        });
        if (state == null) WailscordHost.opened(getIntent());
    }

    private void back() {
        if (fullscreen != null) {
            fullscreenClosed.onCustomViewHidden();
            return;
        }
        WailscordHost.evaluate("window.wailscordBack?.()===true", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WailscordHost.opened(intent);
    }

    void askPermissions(String[] names) { permissions.launch(names); }

    void askDocument(String name, String mime) {
        documentMime = mime;
        documents.launch(name);
    }

    void askFolder() { folders.launch(null); }

    void askFiles(WebChromeClient.FileChooserParams params) {
        Intent intent = params.createIntent();
        String[] types = params.getAcceptTypes();
        if (types.length > 1) intent.setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, types);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        files.launch(intent);
    }

    void setBars(String color, boolean light) {
        try {
            root.setBackgroundColor(Color.parseColor(color));
        } catch (IllegalArgumentException e) {
            return;
        }
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
    }

    void showFullscreen(View view, WebChromeClient.CustomViewCallback closed) {
        if (fullscreen != null) {
            closed.onCustomViewHidden();
            return;
        }
        fullscreen = view;
        fullscreenClosed = closed;
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }

    void hideFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        WindowCompat.getInsetsController(getWindow(), root).show(WindowInsetsCompat.Type.systemBars());
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (page != null) WailscordHost.bridge().onThemeChanged();
    }

    @Override protected void onStart() {
        super.onStart();
        if (page == null) return;
        WailscordHost.bridge().onStart();
    }

    @Override protected void onResume() {
        super.onResume();
        if (page == null) return;
        WailscordHost.bridge().onResume();
        WailscordHost.setForeground(true);
    }

    @Override protected void onPause() {
        super.onPause();
        if (page == null) return;
        WailscordHost.setForeground(false);
        WailscordHost.bridge().onPause();
    }

    @Override protected void onStop() {
        super.onStop();
        if (page != null) WailscordHost.bridge().onStop();
    }

    @Override public void onLowMemory() {
        super.onLowMemory();
        if (page != null) WailscordHost.bridge().onLowMemory();
    }

    @Override protected void onDestroy() {
        if (page != null) {
            hideFullscreen();
            root.removeView(page);
            WailscordHost.detach(this);
        }
        super.onDestroy();
    }
}
