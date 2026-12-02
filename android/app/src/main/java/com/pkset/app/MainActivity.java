package com.pkset.app;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import java.util.ArrayList;
import java.util.List;

/**
 * Future-safe MainActivity for Android 8 (API 26) through Android 15/16+ (API 35/36+):
 * - Never blocks first launch with premature runtime permission popups; exposes a
 *   just-in-time JS bridge ("PkAndroidPermissions") so POST_NOTIFICATIONS, CAMERA,
 *   RECORD_AUDIO, BLUETOOTH_CONNECT, and Android 14+ USE_FULL_SCREEN_INTENT are
 *   requested gracefully only when the user actually triggers those features.
 * - Injects exact WindowInsets (system bars + display cutouts) as CSS custom properties
 *   (--pk-android-inset-top/bottom/left/right) so older and newer Android OEM WebViews
 *   respect notches, punch-holes, and gesture navigation bars cleanly.
 */
public class MainActivity extends BridgeActivity {
    private static final int PK_RUNTIME_PERM_REQUEST_CODE = 41033;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Edge-to-edge compliance for Android 15/16+ with safe-area CSS inset injection for all API levels
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        installSafeAreaInsetBridge();
        installPermissionJsBridge();
    }

    @Override
    public void onResume() {
        super.onResume();
        syncRuntimeStatusToWeb();
    }

    private void installPermissionJsBridge() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            wv.addJavascriptInterface(new PkAndroidPermissionsBridge(), "PkAndroidPermissions");
        }
    }

    private boolean hasPermission(String permission) {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isNotificationPermissionGranted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return hasPermission(Manifest.permission.POST_NOTIFICATIONS);
    }

    private boolean isBluetoothConnectGranted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return hasPermission(Manifest.permission.BLUETOOTH_CONNECT);
    }

    private boolean canUseFullScreenIntentNow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                return nm.canUseFullScreenIntent();
            }
        }
        return true;
    }

    private String buildPermissionStatusJson() {
        int sdkInt = Build.VERSION.SDK_INT;
        boolean notifications = isNotificationPermissionGranted();
        boolean camera = hasPermission(Manifest.permission.CAMERA);
        boolean microphone = hasPermission(Manifest.permission.RECORD_AUDIO);
        boolean bluetoothConnect = isBluetoothConnectGranted();
        boolean fullScreenIntent = canUseFullScreenIntentNow();
        return "{\"sdkInt\":" + sdkInt
                + ",\"notifications\":" + notifications
                + ",\"camera\":" + camera
                + ",\"microphone\":" + microphone
                + ",\"bluetoothConnect\":" + bluetoothConnect
                + ",\"fullScreenIntent\":" + fullScreenIntent
                + ",\"canUseFullScreenIntent\":" + fullScreenIntent + "}";
    }

    private void syncRuntimeStatusToWeb() {
        final String statusJson = buildPermissionStatusJson();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            wv.post(() -> wv.evaluateJavascript(
                    "window.__PK_ANDROID_RUNTIME__=" + statusJson + ";",
                    null
            ));
        }
    }

    private void emitPermissionResultToWeb(boolean allGranted) {
        final String statusJson = buildPermissionStatusJson();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            wv.post(() -> wv.evaluateJavascript(
                    "window.__PK_ANDROID_RUNTIME__=" + statusJson + ";"
                            + "window.dispatchEvent(new CustomEvent('pkchat-android-permissions-result',{detail:"
                            + "{\"granted\":" + allGranted + ",\"status\":" + statusJson + "}}));",
                    null
            ));
        }
    }

    private void requestPermissionsIfNeeded(List<String> requested) {
        List<String> missing = new ArrayList<>();
        for (String perm : requested) {
            if (!hasPermission(perm)) {
                missing.add(perm);
            }
        }
        if (missing.isEmpty()) {
            emitPermissionResultToWeb(true);
            return;
        }
        runOnUiThread(() -> ActivityCompat.requestPermissions(
                this,
                missing.toArray(new String[0]),
                PK_RUNTIME_PERM_REQUEST_CODE
        ));
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            @NonNull String[] permissions,
            @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PK_RUNTIME_PERM_REQUEST_CODE) {
            boolean allGranted = true;
            for (int result : grantResults) {
                if (result != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }
            emitPermissionResultToWeb(allGranted);
        }
    }

    private class PkAndroidPermissionsBridge {
        @JavascriptInterface
        public String getPermissionStatusJson() {
            return buildPermissionStatusJson();
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            List<String> perms = new ArrayList<>();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS);
            }
            requestPermissionsIfNeeded(perms);
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            List<String> perms = new ArrayList<>();
            perms.add(Manifest.permission.CAMERA);
            requestPermissionsIfNeeded(perms);
        }

        @JavascriptInterface
        public void requestAudioPermission() {
            List<String> perms = new ArrayList<>();
            perms.add(Manifest.permission.RECORD_AUDIO);
            requestPermissionsIfNeeded(perms);
        }

        @JavascriptInterface
        public void requestCallPermissions(boolean includeVideo) {
            List<String> perms = new ArrayList<>();
            perms.add(Manifest.permission.RECORD_AUDIO);
            if (includeVideo) {
                perms.add(Manifest.permission.CAMERA);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                perms.add(Manifest.permission.BLUETOOTH_CONNECT);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS);
            }
            requestPermissionsIfNeeded(perms);
        }

        @JavascriptInterface
        public void openFullScreenIntentSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                    // Fallback to standard app notification settings below
                }
                try {
                    Intent notifIntent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    notifIntent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(notifIntent);
                } catch (Exception ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Non-fatal on restricted OEM ROMs
                }
            });
        }
    }

    private void installSafeAreaInsetBridge() {
        View rootView = findViewById(android.R.id.content);
        if (rootView == null) return;

        ViewCompat.setOnApplyWindowInsetsListener(rootView, (view, windowInsets) -> {
            Insets barsAndCutout = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 1f;

            final int topDp = Math.round(barsAndCutout.top / density);
            final int bottomDp = Math.round(barsAndCutout.bottom / density);
            final int leftDp = Math.round(barsAndCutout.left / density);
            final int rightDp = Math.round(barsAndCutout.right / density);

            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView wv = getBridge().getWebView();
                String js = "(function(){var r=document.documentElement.style;"
                        + "r.setProperty('--pk-android-inset-top','" + topDp + "px');"
                        + "r.setProperty('--pk-android-inset-bottom','" + bottomDp + "px');"
                        + "r.setProperty('--pk-android-inset-left','" + leftDp + "px');"
                        + "r.setProperty('--pk-android-inset-right','" + rightDp + "px');"
                        + "})();";
                wv.post(() -> wv.evaluateJavascript(js, null));
            }
            return windowInsets;
        });
    }
}
