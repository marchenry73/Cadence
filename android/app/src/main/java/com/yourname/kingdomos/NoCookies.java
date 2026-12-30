package com.yourname.kingdomos;

import java.io.IOException;
import java.net.CookieHandler;
import java.net.URI;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Keeps cookies out of the update download, both ways.
 *
 * Android has one cookie handler for the whole app, and Capacitor puts the web
 * page's cookies in it. So this stands in front of it for one download: the
 * downloading thread gets none, every other thread still gets what it had.
 */
final class NoCookies extends CookieHandler implements AutoCloseable {

    private final Thread downloading = Thread.currentThread();
    private final CookieHandler before = CookieHandler.getDefault();

    NoCookies() {
        CookieHandler.setDefault(this);
    }

    @Override
    public Map<String, List<String>> get(URI uri, Map<String, List<String>> headers) throws IOException {
        return before == null || Thread.currentThread() == downloading ? Collections.emptyMap() : before.get(uri, headers);
    }

    @Override
    public void put(URI uri, Map<String, List<String>> headers) throws IOException {
        if (before != null && Thread.currentThread() != downloading) before.put(uri, headers);
    }

    /** Puts the old handler back, unless someone else has set a new one meanwhile. */
    @Override
    public void close() {
        if (CookieHandler.getDefault() == this) CookieHandler.setDefault(before);
    }
}
