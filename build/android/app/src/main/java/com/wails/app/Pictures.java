package com.wails.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Shader;
import android.net.Uri;
import android.util.Log;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

final class Pictures {
    private static final Pattern HOST = Pattern.compile("https://[\\w.-]+\\.discordapp\\.(?:com|net)/.*");
    private static final int AVATAR = 1 << 20, IMAGE = 8 << 20;
    private static final long KEEP = TimeUnit.DAYS.toMillis(1);

    private Pictures() {}

    private static byte[] load(Context context, String url, int limit) {
        if (!HOST.matcher(url).matches()) return null;
        OkHttpClient client = Network.client(context).newBuilder().callTimeout(5, TimeUnit.SECONDS).build();
        try (Response response = client.newCall(new Request.Builder().url(url).build()).execute()) {
            if (!response.isSuccessful() || response.body() == null || response.body().source().request(limit + 1L)) return null;
            return response.body().bytes();
        } catch (IOException e) {
            Log.w("Wailscord", "a notification picture did not load: " + e.getMessage());
            return null;
        }
    }

    static Bitmap round(Context context, String url) {
        byte[] data = load(context, url, AVATAR);
        Bitmap picture = data == null ? null : BitmapFactory.decodeByteArray(data, 0, data.length);
        if (picture == null) return null;
        int size = Math.min(picture.getWidth(), picture.getHeight());
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(out).drawCircle(size / 2f, size / 2f, size / 2f, paint);
        return out;
    }

    static Uri image(Context context, String url, String name) {
        byte[] data = load(context, url, IMAGE);
        if (data == null) return null;
        File folder = new File(context.getCacheDir(), "push"), file = new File(folder, name);
        try {
            Files.createDirectories(folder.toPath());
            File[] old = folder.listFiles((dir, other) -> new File(dir, other).lastModified() < System.currentTimeMillis() - KEEP);
            if (old != null) for (File expired : old) Files.deleteIfExists(expired.toPath());
            Files.write(file.toPath(), data);
        } catch (IOException e) {
            Log.w("Wailscord", "a notification picture was not saved: " + e.getMessage());
            return null;
        }
        return FileProvider.getUriForFile(context, context.getPackageName() + ".files", file);
    }
}
