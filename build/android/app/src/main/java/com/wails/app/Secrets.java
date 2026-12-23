package com.wails.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;

final class Secrets {
    private static final String ALIAS = "wailscord-secrets";
    private static final int IV = 12;

    private final SharedPreferences values;

    Secrets(Context context) { values = context.getSharedPreferences("secrets", Context.MODE_PRIVATE); }

    private static Key key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key key = store.getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return generator.generateKey();
    }

    synchronized String get(String name) throws Exception {
        String stored = values.getString(name, null);
        if (stored == null) return null;
        byte[] data = Base64.decode(stored, Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        try {
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, IV));
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(data, IV, data.length - IV), StandardCharsets.UTF_8);
        } catch (AEADBadTagException e) {
            delete(name);
            return null;
        }
    }

    synchronized void set(String name, String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] data = Arrays.copyOf(cipher.getIV(), IV + sealed.length);
        System.arraycopy(sealed, 0, data, IV, sealed.length);
        if (!values.edit().putString(name, Base64.encodeToString(data, Base64.NO_WRAP)).commit()) {
            throw new GeneralSecurityException("could not store the secret");
        }
    }

    synchronized void delete(String name) throws GeneralSecurityException {
        if (!values.edit().remove(name).commit()) throw new GeneralSecurityException("could not remove the secret");
    }
}
