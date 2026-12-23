package com.wails.app;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import okhttp3.Cache;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.Dispatcher;
import okhttp3.Headers;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.BufferedSink;
import okio.ByteString;

final class Network {
    private static final String USER_AGENT = "Discord-Android/" + BuildConfig.DISCORD_VERSION + ";RNA";
    private static final int MAX_REQUESTS = 128;
    private static final int CACHE_SIZE = 10 * 1024 * 1024;
    private static final int CHUNK = 64 * 1024;
    private static final long MAX_QUEUED = 1024 * 1024;
    private static final int END = -1;
    private static final int FAILED = -2;

    private static final Map<Long, Exchange> exchanges = new ConcurrentHashMap<>();
    private static final Map<Long, Socket> sockets = new ConcurrentHashMap<>();

    private static OkHttpClient client;

    private Network() {}

    private static native boolean nativeAttach();
    private static native void nativeEvent(long id, byte[] event);
    private static native void nativeMessage(long id, byte[] data, boolean binary);
    private static native int nativeUpload(long id, ByteBuffer out, boolean restart);

    static void start(Context context) {
        client(context);
        if (!nativeAttach()) throw new IllegalStateException("the native library does not match this app");
    }

    static synchronized OkHttpClient client(Context context) {
        if (client != null) return client;
        Dispatcher dispatcher = new Dispatcher();
        dispatcher.setMaxRequests(MAX_REQUESTS);
        dispatcher.setMaxRequestsPerHost(MAX_REQUESTS);
        client = new OkHttpClient.Builder()
                .connectTimeout(0, TimeUnit.MILLISECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .writeTimeout(0, TimeUnit.MILLISECONDS)
                .cache(new Cache(new File(context.getCacheDir(), "http-cache"), CACHE_SIZE))
                .dispatcher(dispatcher)
                .followRedirects(false)
                .followSslRedirects(false)
                .addInterceptor(chain -> chain.proceed(chain.request().newBuilder()
                        .removeHeader("User-Agent").addHeader("User-Agent", USER_AGENT).build()))
                .build();
        return client;
    }

    static void open(JSONObject in) throws JSONException {
        long id = in.getLong("id");
        HttpUrl url = HttpUrl.parse(in.getString("url"));
        if (url == null) throw new IllegalArgumentException("invalid address");
        Request.Builder request = new Request.Builder().url(url);
        if (in.getBoolean("socket")) openSocket(id, request, in.getJSONArray("headers"));
        else openExchange(id, url, request, in);
    }

    private static void openExchange(long id, HttpUrl url, Request.Builder request, JSONObject in) throws JSONException {
        JSONArray headers = in.getJSONArray("headers");
        List<Cookie> cookies = new ArrayList<>();
        MediaType type = null;
        for (int i = 0; i < headers.length(); i++) {
            String name = headers.getJSONArray(i).getString(0), value = headers.getJSONArray(i).getString(1);
            if (name.equals("Cookie")) {
                for (String pair : value.split("; ")) {
                    int split = pair.indexOf('=');
                    cookies.add(new Cookie.Builder().name(pair.substring(0, split)).value(pair.substring(split + 1)).domain(url.host()).build());
                }
                continue;
            }
            if (name.equals("Content-Type")) type = MediaType.parse(value);
            request.addHeader(name, value);
        }
        Upload upload = in.getBoolean("upload") ? new Upload(id, type, in.getLong("length"), in.getBoolean("replay")) : null;
        request.method(in.getString("method"), upload);
        OkHttpClient.Builder builder = client.newBuilder().cookieJar(new Cookies(cookies));
        if (!in.getBoolean("cache")) builder.cache(null);
        Exchange exchange = new Exchange(id, builder.build().newCall(request.build()));
        exchanges.put(id, exchange);
        exchange.call.enqueue(exchange);
    }

    private static void openSocket(long id, Request.Builder request, JSONArray headers) throws JSONException {
        for (int i = 0; i < headers.length(); i++) {
            request.addHeader(headers.getJSONArray(i).getString(0), headers.getJSONArray(i).getString(1));
        }
        OkHttpClient connector = client.newBuilder().connectTimeout(10, TimeUnit.SECONDS).writeTimeout(10, TimeUnit.SECONDS).build();
        Socket socket = new Socket(id);
        sockets.put(id, socket);
        socket.connection = connector.newWebSocket(request.build(), socket);
    }

    static void cancel(long id) {
        Exchange exchange = exchanges.get(id);
        if (exchange != null) {
            exchange.call.cancel();
            exchange.finish();
        }
        Socket socket = sockets.remove(id);
        if (socket != null) socket.connection.cancel();
    }

    static void shut(long id, int code, String reason) {
        Socket socket = sockets.get(id);
        if (socket != null) socket.connection.close(code, reason);
    }

    static int read(long id, ByteBuffer out) {
        Exchange exchange = exchanges.get(id);
        return exchange == null ? FAILED : exchange.read(out);
    }

    static boolean send(long id, ByteBuffer data, boolean binary) throws InterruptedException {
        Socket socket = sockets.get(id);
        while (socket != null && socket.connection.queueSize() > MAX_QUEUED) {
            Thread.sleep(10);
            socket = sockets.get(id);
        }
        if (socket == null) return false;
        return binary ? socket.connection.send(ByteString.of(data)) : socket.connection.send(StandardCharsets.UTF_8.decode(data).toString());
    }

    private static void event(long id, Object... values) {
        JSONObject out = new JSONObject();
        try {
            for (int i = 0; i < values.length; i += 2) out.put((String) values[i], values[i + 1]);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        nativeEvent(id, out.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static void head(long id, Response response) {
        Headers headers = response.headers();
        JSONArray out = new JSONArray();
        for (int i = 0; i < headers.size(); i++) out.put(new JSONArray().put(headers.name(i)).put(headers.value(i)));
        event(id, "status", response.code(), "headers", out);
    }

    private static void fail(long id, Throwable error) {
        String message = error.getMessage();
        event(id, "error", message == null || message.isEmpty() ? error.getClass().getSimpleName() : message);
    }

    private static final class Cookies implements CookieJar {
        private final List<Cookie> cookies;

        Cookies(List<Cookie> cookies) { this.cookies = cookies; }

        @Override public List<Cookie> loadForRequest(HttpUrl url) { return cookies; }

        @Override public void saveFromResponse(HttpUrl url, List<Cookie> received) {}
    }

    private static final class Upload extends RequestBody {
        private final long id;
        private final MediaType type;
        private final long length;
        private final boolean replay;

        Upload(long id, MediaType type, long length, boolean replay) {
            this.id = id;
            this.type = type;
            this.length = length;
            this.replay = replay;
        }

        @Override public MediaType contentType() { return type; }

        @Override public long contentLength() { return length; }

        @Override public boolean isOneShot() { return !replay; }

        @Override public void writeTo(BufferedSink sink) throws IOException {
            ByteBuffer chunk = ByteBuffer.allocateDirect(length < 0 ? CHUNK : (int) Math.max(1, Math.min(length, CHUNK)));
            Buffer window = chunk;
            int count = nativeUpload(id, chunk, true);
            while (count >= 0) {
                window.limit(count);
                sink.write(chunk);
                window.clear();
                count = nativeUpload(id, chunk, false);
            }
            if (count != END) throw new IOException("the upload was interrupted");
        }
    }

    private static final class Exchange implements Callback {
        private final long id;
        private final Call call;
        private Response response;
        private boolean finished;

        Exchange(long id, Call call) {
            this.id = id;
            this.call = call;
        }

        @Override public void onResponse(Call call, Response answer) {
            synchronized (this) {
                response = answer;
                if (finished) {
                    answer.close();
                    return;
                }
            }
            head(id, answer);
        }

        @Override public void onFailure(Call call, IOException e) {
            finish();
            fail(id, e);
        }

        synchronized int read(ByteBuffer out) {
            if (finished) return FAILED;
            try {
                int count = response.body().source().read(out);
                if (count == END) finish();
                return count;
            } catch (IOException e) {
                finish();
                fail(id, e);
                return FAILED;
            }
        }

        synchronized void finish() {
            finished = true;
            exchanges.remove(id);
            if (response != null) response.close();
        }
    }

    private static final class Socket extends WebSocketListener {
        private final long id;
        private volatile WebSocket connection;

        Socket(long id) { this.id = id; }

        @Override public void onOpen(WebSocket socket, Response response) { head(id, response); }

        @Override public void onMessage(WebSocket socket, String text) {
            nativeMessage(id, text.getBytes(StandardCharsets.UTF_8), false);
        }

        @Override public void onMessage(WebSocket socket, ByteString bytes) { nativeMessage(id, bytes.toByteArray(), true); }

        @Override public void onClosing(WebSocket socket, int code, String reason) {
            sockets.remove(id);
            boolean empty = code == 1005;
            if (empty) socket.cancel();
            else socket.close(code, null);
            event(id, "code", empty ? 0 : code, "reason", reason);
        }

        @Override public void onFailure(WebSocket socket, Throwable error, Response response) {
            sockets.remove(id);
            if (response != null && response.code() != 101) head(id, response);
            fail(id, error);
        }
    }
}
