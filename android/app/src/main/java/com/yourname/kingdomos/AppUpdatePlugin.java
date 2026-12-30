package com.yourname.kingdomos;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone's half of updating: say what is installed, download the app file,
 * hand it to Android. www/js/update.js reads the release note (version.json) and
 * decides what to do with it.
 *
 * The page comes from the live site, so nothing it says is taken on trust: only
 * a file from our own folder, byte for byte the published one, that is this app
 * and newer, reaches the installer. Android then asks the person itself.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    // one at a time: a second download would write over the first
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
    }

    /** Resolves { version, versionCode } of the app on this phone. */
    @PluginMethod
    public void installed(PluginCall call) {
        try {
            PackageInfo info = installedInfo();
            JSObject result = new JSObject();
            result.put("version", info.versionName);
            result.put("versionCode", codeOf(info));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Android did not say which version this is.", "unknown", e);
        }
    }

    /** Downloads { url, size, sha256, versionCode } unless it is already here, telling "progress". */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        long size = call.getData().optLong("size", 0);
        long versionCode = call.getData().optLong("versionCode", 0);
        if (
            !UpdateRules.mayDownload(url, BuildConfig.UPDATE_FILES_URL) ||
            !UpdateRules.isSha256(sha256) ||
            size <= 0 ||
            size > UpdateRules.MAX_BYTES
        ) {
            call.reject("That is not a Cadence update.", "wrong-file");
            return;
        }
        worker.execute(() -> {
            File target = apk();
            try {
                if (!UpdateRules.isPublishedFile(target, size, sha256)) {
                    fetch(url, size, target);
                    if (!UpdateRules.isPublishedFile(target, size, sha256)) {
                        target.delete();
                        call.reject("The download was cut off or damaged.", "damaged");
                        return;
                    }
                }
                PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(target.getPath(), 0);
                if (
                    info == null ||
                    !getContext().getPackageName().equals(info.packageName) ||
                    codeOf(info) != versionCode ||
                    versionCode <= codeOf(installedInfo())
                ) {
                    target.delete();
                    call.reject("That is not a newer Cadence.", "wrong-file");
                    return;
                }
                call.resolve();
            } catch (TooLongException e) {
                target.delete();
                call.reject("The file is not the published one.", "damaged", e);
            } catch (Exception e) {
                target.delete();
                call.reject("The download did not finish.", "network", e);
            }
        });
    }

    /** Opens Android's installer on the downloaded file. Android asks the person. */
    @PluginMethod
    public void install(PluginCall call) {
        File file = apk();
        if (!file.isFile()) {
            call.reject("There is no downloaded update.", "missing");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException e) {
            call.reject("Android did not open its installer.", "installer", e);
        }
    }

    /** Throws away a downloaded file that is no longer wanted. */
    @PluginMethod
    public void clear(PluginCall call) {
        worker.execute(() -> {
            apk().delete();
            call.resolve();
        });
    }

    // Under the cache folder, which res/xml/file_paths.xml lets the installer read.
    private File apk() {
        File folder = new File(getContext().getCacheDir(), "updates");
        folder.mkdirs();
        return new File(folder, "cadence.apk");
    }

    private PackageInfo installedInfo() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
    }

    @SuppressWarnings("deprecation")
    private static long codeOf(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    /** More bytes than were published: another file, not a bad connection. */
    private static class TooLongException extends IOException {}

    private void fetch(String url, long size, File target) throws IOException {
        try (NoCookies none = new NoCookies()) {
            fetchBare(url, size, target);
        }
    }

    private void fetchBare(String url, long size, File target) throws IOException {
        // never follows a redirect: the published file is served at its own address
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(30_000);
        connection.setUseCaches(false);
        // the default names the phone's model and Android version
        connection.setRequestProperty("User-Agent", "app-update");
        try {
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("status " + status);
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                long done = 0;
                int shown = -1;
                int read;
                while ((read = in.read(buffer)) > 0) {
                    done += read;
                    if (done > size) throw new TooLongException();
                    out.write(buffer, 0, read);
                    int percent = (int) ((done * 100) / size);
                    if (percent != shown) {
                        shown = percent;
                        JSObject progress = new JSObject();
                        progress.put("percent", percent);
                        notifyListeners("progress", progress);
                    }
                }
            }
        } finally {
            connection.disconnect();
        }
    }
}
