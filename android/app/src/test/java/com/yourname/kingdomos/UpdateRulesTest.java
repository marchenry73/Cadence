package com.yourname.kingdomos;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Test;

public class UpdateRulesTest {

    private static final String FOLDER = "https://marchenry73.github.io/Cadence/downloads/";
    // sha256 of the three bytes "abc", the standard's own example
    private static final String ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    @Test
    public void onlyAppFilesInTheDownloadsFolder() {
        assertEquals(FOLDER, BuildConfig.UPDATE_FILES_URL);
        assertTrue(UpdateRules.mayDownload(FOLDER + "cadence-latest.apk", FOLDER));
        for (String url : new String[] {
            null,
            "",
            FOLDER,
            "http://marchenry73.github.io/Cadence/downloads/cadence-latest.apk",
            "https://marchenry73.github.io/Other/downloads/cadence-latest.apk",
            "https://marchenry73.github.io.example.com/Cadence/downloads/cadence-latest.apk",
            FOLDER + "../../Other/a.apk",
            FOLDER + "sub/a.apk",
            FOLDER + "%2e%2e/a.apk",
            FOLDER + "a.apk?x=1",
            FOLDER + ".apk",
            FOLDER + "a.html",
        }) {
            assertFalse(String.valueOf(url), UpdateRules.mayDownload(url, FOLDER));
        }
    }

    @Test
    public void aCutOrChangedFileIsNotThePublishedOne() throws Exception {
        File file = File.createTempFile("update", ".apk");
        try {
            Files.write(file.toPath(), "abc".getBytes(StandardCharsets.UTF_8));
            assertEquals(ABC, UpdateRules.sha256(file));
            assertTrue(UpdateRules.isPublishedFile(file, 3, ABC));
            assertFalse(UpdateRules.isPublishedFile(file, 4, ABC));
            assertFalse(UpdateRules.isPublishedFile(file, 3, null));
            Files.write(file.toPath(), "abd".getBytes(StandardCharsets.UTF_8));
            assertFalse(UpdateRules.isPublishedFile(file, 3, ABC));
        } finally {
            file.delete();
        }
        assertFalse(UpdateRules.isPublishedFile(file, 3, ABC));
    }
}
