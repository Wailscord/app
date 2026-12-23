package com.wails.app;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

final class HostResponse extends InputStream {
    private final long id;
    private final int size;
    private long skip;
    private boolean closed;

    private HostResponse(long id, long skip, long size) {
        this.id = id;
        this.skip = skip;
        this.size = (int) Math.min(size, Integer.MAX_VALUE);
    }

    static WebResourceResponse open(WebResourceRequest request) {
        long id = 0;
        try {
            JSONObject in = new JSONObject().put("method", request.getMethod()).put("url", request.getUrl().toString())
                    .put("headers", new JSONObject(request.getRequestHeaders()));
            id = WailscordHost.nativeOpen(in.toString().getBytes(StandardCharsets.UTF_8));
            if (id == 0) return empty(400, "Bad Request");
            JSONObject head = new JSONObject(new String(WailscordHost.nativeHead(id), StandardCharsets.UTF_8));
            Map<String, String> headers = new HashMap<>();
            JSONObject values = head.getJSONObject("headers");
            for (Iterator<String> keys = values.keys(); keys.hasNext(); ) {
                String key = keys.next();
                headers.put(key, values.getString(key));
            }
            int status = head.getInt("status");
            if (status >= 300 && status < 400) {
                WailscordHost.nativeClose(id);
                return empty(502, "Bad Gateway");
            }
            String contentType = headers.remove("Content-Type"), length = headers.remove("Content-Length");
            String[] type = (contentType == null ? "application/octet-stream" : contentType).split(";", 2);
            String charset = type.length > 1 && type[1].contains("charset=") ? type[1].substring(type[1].indexOf('=') + 1).trim() : null;
            String reason = head.getString("reason");
            long start = status == 206 ? rangeStart(headers.get("Content-Range")) : 0;
            return new WebResourceResponse(type[0].trim(), charset, status, reason.isEmpty() ? "Status" : reason, headers,
                    new HostResponse(id, start, length == null ? Integer.MAX_VALUE : start + Long.parseLong(length)));
        } catch (JSONException e) {
            if (id != 0) WailscordHost.nativeClose(id);
            return empty(500, "Internal Error");
        }
    }

    static WebResourceResponse empty(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, new HashMap<>(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    private static long rangeStart(String range) {
        if (range == null || !range.startsWith("bytes ")) return 0;
        int dash = range.indexOf('-');
        try {
            return dash < 0 ? 0 : Long.parseLong(range.substring(6, dash).trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    @Override public long skip(long count) {
        long done = Math.min(count, skip);
        skip -= done;
        byte[] buffer = new byte[16384];
        while (done < count) {
            int n = read(buffer, 0, (int) Math.min(buffer.length, count - done));
            if (n < 0) break;
            done += n;
        }
        return done;
    }

    @Override public int read() {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
    }

    @Override public int read(byte[] out, int offset, int length) {
        return length == 0 ? 0 : closed ? -1 : WailscordHost.nativeRead(id, out, offset, length);
    }

    @Override public int available() { return closed ? 0 : size; }

    @Override public void close() {
        if (closed) return;
        closed = true;
        WailscordHost.nativeClose(id);
    }
}
