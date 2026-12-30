package com.yourname.kingdomos;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import java.net.CookieHandler;
import java.net.URI;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Test;

public class NoCookiesTest {

    private static final URI SITE = URI.create("https://marchenry73.github.io/Cadence/");
    private static final Map<String, List<String>> COOKIE =
        Collections.singletonMap("Cookie", Collections.singletonList("a=1"));

    private int kept = 0;
    private final CookieHandler page = new CookieHandler() {
        @Override
        public Map<String, List<String>> get(URI uri, Map<String, List<String>> headers) {
            return COOKIE;
        }

        @Override
        public void put(URI uri, Map<String, List<String>> headers) {
            kept++;
        }
    };

    @After
    public void reset() {
        CookieHandler.setDefault(null);
    }

    @Test
    public void theDownloadSendsAndKeepsNone() throws Exception {
        CookieHandler.setDefault(page);
        try (NoCookies none = new NoCookies()) {
            assertTrue(CookieHandler.getDefault().get(SITE, COOKIE).isEmpty());
            CookieHandler.getDefault().put(SITE, COOKIE);
            assertEquals(0, kept);
        }
        assertSame(page, CookieHandler.getDefault());
    }

    @Test
    public void thePageKeepsItsOwnMeanwhile() throws Exception {
        CookieHandler.setDefault(page);
        AtomicReference<Object> seen = new AtomicReference<>();
        try (NoCookies none = new NoCookies()) {
            Thread other = new Thread(() -> {
                try {
                    seen.set(CookieHandler.getDefault().get(SITE, COOKIE));
                    CookieHandler.getDefault().put(SITE, COOKIE);
                } catch (Exception e) {
                    seen.set(e);
                }
            });
            other.start();
            other.join();
        }
        assertEquals(COOKIE, seen.get());
        assertEquals(1, kept);
    }

    @Test
    public void worksWithNoHandlerAndLeavesANewerOneAlone() throws Exception {
        try (NoCookies none = new NoCookies()) {
            assertTrue(CookieHandler.getDefault().get(SITE, COOKIE).isEmpty());
            CookieHandler.setDefault(page);
        }
        assertSame(page, CookieHandler.getDefault());
    }
}
