package com.yourname.kingdomos;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * What the updater will and will not touch. Plain Java, so it runs in a unit
 * test without a phone.
 *
 * Android itself refuses an update signed with another key. These checks come
 * before that, so a wrong or cut-off file is named in words and never reaches
 * the installer.
 */
final class UpdateRules {

    /** An app file far bigger than ours is not ours; stops a bad link filling the phone. */
    static final long MAX_BYTES = 200L * 1024 * 1024;

    private UpdateRules() {}

    /** Whether `url` is an app file directly inside the folder releases are published in. */
    static boolean mayDownload(String url, String folder) {
        if (url == null || folder == null || folder.isEmpty()) return false;
        if (!url.startsWith(folder)) return false;
        // no other folder, no query, no escapes that could hide either
        return url.substring(folder.length()).matches("[A-Za-z0-9_-][A-Za-z0-9._-]*\\.apk");
    }

    static boolean isSha256(String text) {
        return text != null && text.matches("[0-9a-f]{64}");
    }

    static String sha256(File file) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e); // every Android has it
        }
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) digest.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    /** Whether `file` is, byte for byte, the one that was published. */
    static boolean isPublishedFile(File file, long size, String sha256) throws IOException {
        return file.isFile() && file.length() == size && isSha256(sha256) && sha256(file).equals(sha256);
    }
}
