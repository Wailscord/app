package com.wails.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

final class PushStore {
    private static final String ENABLED = "enabled", INVITES = "hideInvites", SILENT = "silent";
    private static final String CURRENT = "current", NAMES = "names", SHOWN = "shown", ASKED = "asked";
    private static final int REMEMBERED = 100;

    private final SharedPreferences values;

    PushStore(Context context) { values = context.getSharedPreferences("push", Context.MODE_PRIVATE); }

    void saveSettings(JSONObject in) throws JSONException {
        values.edit().putBoolean(ENABLED, in.getBoolean(ENABLED)).putBoolean(INVITES, in.getBoolean(INVITES))
                .putBoolean(SILENT, in.getBoolean(SILENT)).apply();
    }

    boolean enabled() { return values.getBoolean(ENABLED, true); }

    boolean hidesInvites() { return values.getBoolean(INVITES, false); }

    boolean silent() { return values.getBoolean(SILENT, false); }

    void saveAccounts(JSONObject in) throws JSONException {
        values.edit().putString(CURRENT, in.getString(CURRENT)).putString(NAMES, in.getJSONObject(NAMES).toString()).apply();
    }

    private JSONObject names() {
        try {
            return new JSONObject(values.getString(NAMES, "{}"));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    String account(String receiver) {
        JSONObject names = names();
        if (!receiver.isEmpty()) return names.has(receiver) ? receiver : "";
        String current = values.getString(CURRENT, "");
        if (current.isEmpty() && names.length() == 1) return names.keys().next();
        return names.has(current) ? current : "";
    }

    String label(String account) {
        JSONObject names = names();
        return names.length() < 2 || account.equals(values.getString(CURRENT, "")) ? null : names.optString(account);
    }

    boolean firstTime(String message) {
        synchronized (PushStore.class) {
            List<String> shown = new ArrayList<>(Arrays.asList(values.getString(SHOWN, "").split(",")));
            if (shown.contains(message)) return false;
            shown.add(message);
            values.edit().putString(SHOWN, String.join(",", shown.subList(Math.max(0, shown.size() - REMEMBERED), shown.size()))).apply();
            return true;
        }
    }

    boolean firstQuestion() {
        if (values.getBoolean(ASKED, false)) return false;
        values.edit().putBoolean(ASKED, true).apply();
        return true;
    }
}
