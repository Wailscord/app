package com.wails.app;

import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;

import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

final class Requests {
    private static final Set<String> allowed = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private static final Pattern PRIVATE = Pattern.compile("localhost|.*\\.localhost|.*\\.local|[^.:]+|[0-9.]+|\\[.*", Pattern.CASE_INSENSITIVE);
    private static volatile Pattern[] blocked = {};

    private Requests() {}

    static void allow(String document, boolean allow) {
        String script = document.substring(0, document.lastIndexOf('/') + 1) + "host.js";
        if (allow) {
            allowed.add(document);
            allowed.add(script);
        } else {
            allowed.remove(document);
            allowed.remove(script);
        }
    }

    static void block(JSONArray filters) throws JSONException {
        Pattern[] next = new Pattern[filters.length()];
        for (int i = 0; i < next.length; i++) next[i] = Pattern.compile(filters.getString(i), Pattern.CASE_INSENSITIVE);
        blocked = next;
    }

    static boolean permitted(Uri uri) {
        String url = uri.toString(), scheme = uri.getScheme(), host = uri.getHost();
        if ("data".equals(scheme) || "blob".equals(scheme) || "about".equals(scheme)) return true;
        if (allowed.contains(url)) return true;
        if (!"https".equals(scheme) || host == null || PRIVATE.matcher(host.replaceFirst("\\.$", "")).matches()) return false;
        return untracked(url);
    }

    static boolean untracked(String url) {
        for (Pattern pattern : blocked) if (pattern.matcher(url).find()) return false;
        return true;
    }
}
