package com.pkset.app;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.ArrayList;
import java.util.List;

/**
 * Future-safe MainActivity for Android 8 (API 26) through Android 15/16+ (API 35/36+):
 * - Exposes a just-in-time JS bridge ("PkAndroidPermissions") so RECORD_AUDIO, CAMERA,
 *   BLUETOOTH_CONNECT, POST_NOTIFICATIONS, and Android 14+ USE_FULL_SCREEN_INTENT are
 *   requested automatically when a call starts, without requiring manual phone settings.
 * - Subclasses BridgeWebChromeClient so WebView getUserMedia() permission requests
 *   automatically trigger runtime Android permission prompts if needed and immediately
 *   grant WebRTC audio/video capture once allowed.
 * - Routes WebRTC call audio cleanly via AudioManager (MODE_IN_COMMUNICATION + speaker/earpiece)
 *   and allows remote call audio/video autoplay without user-gesture blocks.
 * - Injects exact WindowInsets (system bars + display cutouts) as CSS custom properties
 *   (--pk-android-inset-top/bottom/left/right).
 */
public class MainActivity extends BridgeActivity {
    private static final int PK_RUNTIME_PERM_REQUEST_CODE = 41033;
    private static final int PK_WEBVIEW_PERM_REQUEST_CODE = 41034;

    private PermissionRequest pendingWebPermissionRequest = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Edge-to-edge compliance for Android 15/16+ with safe-area CSS inset injection for all API levels
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        installSafeAreaInsetBridge();
        installPermissionJsBridge();
        configureCallWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        syncRuntimeStatusToWeb();
    }

    @Override
    public void onDestroy() {
        if (pendingWebPermissionRequest != null) {
            try {
                pendingWebPermissionRequest.deny();
            } catch (Exception ignored) {
                // Ignore if already settled
            }
            pendingWebPermissionRequest = null;
        }
        applyCallAudioMode(false, false);
        super.onDestroy();
    }

    private void configureCallWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView wv = getBridge().getWebView();
        WebSettings settings = wv.getSettings();
        if (settings != null) {
            // Allow remote WebRTC audio & video streams to play immediately on connect
            settings.setMediaPlaybackRequiresUserGesture(false);
        }
        wv.setWebChromeClient(new PkCallWebChromeClient(getBridge()));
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

    private void resolvePendingWebPermissionRequest() {
        final PermissionRequest req = pendingWebPermissionRequest;
        pendingWebPermissionRequest = null;
        if (req == null) return;

        List<String> grantedResources = new ArrayList<>();
        for (String res : req.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                if (hasPermission(Manifest.permission.RECORD_AUDIO)) {
                    grantedResources.add(res);
                }
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                if (hasPermission(Manifest.permission.CAMERA)) {
                    grantedResources.add(res);
                }
            } else {
                grantedResources.add(res);
            }
        }

        runOnUiThread(() -> {
            try {
                if (!grantedResources.isEmpty()) {
                    req.grant(grantedResources.toArray(new String[0]));
                } else {
                    req.deny();
                }
            } catch (Exception ignored) {
                // Request may already be cancelled if page navigated
            }
        });
    }

    private class PkCallWebChromeClient extends BridgeWebChromeClient {
        PkCallWebChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            if (request == null) return;

            List<String> missingAndroidPerms = new ArrayList<>();
            for (String res : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                        && !hasPermission(Manifest.permission.RECORD_AUDIO)) {
                    missingAndroidPerms.add(Manifest.permission.RECORD_AUDIO);
                } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                        && !hasPermission(Manifest.permission.CAMERA)) {
                    missingAndroidPerms.add(Manifest.permission.CAMERA);
                }
            }

            if (missingAndroidPerms.isEmpty()) {
                runOnUiThread(() -> {
                    try {
                        request.grant(request.getResources());
                    } catch (Exception ignored) {
                        // Ignore if request already settled
                    }
                });
                return;
            }

            // Deny any previous stale pending request before prompting for the new one
            if (pendingWebPermissionRequest != null) {
                try {
                    pendingWebPermissionRequest.deny();
                } catch (Exception ignored) {
                    // Ignore
                }
            }
            pendingWebPermissionRequest = request;

            runOnUiThread(() -> ActivityCompat.requestPermissions(
                    MainActivity.this,
                    missingAndroidPerms.toArray(new String[0]),
                    PK_WEBVIEW_PERM_REQUEST_CODE
            ));
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingWebPermissionRequest == request) {
                pendingWebPermissionRequest = null;
            }
            super.onPermissionRequestCanceled(request);
        }
    }

    @SuppressWarnings("deprecation")
    private void applyCallAudioMode(boolean active, boolean speakerOn) {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (active) {
                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    boolean routed = false;
                    int targetType = speakerOn
                            ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                            : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                    for (AudioDeviceInfo dev : am.getAvailableCommunicationDevices()) {
                        if (dev.getType() == targetType) {
                            routed = am.setCommunicationDevice(dev);
                            break;
                        }
                    }
                    if (!routed) {
                        am.setSpeakerphoneOn(speakerOn);
                    }
                } else {
                    am.setSpeakerphoneOn(speakerOn);
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    am.clearCommunicationDevice();
                }
                am.setSpeakerphoneOn(false);
                am.setMode(AudioManager.MODE_NORMAL);
            }
        } catch (Exception ignored) {
            // Non-fatal on emulators or restricted OEM devices
        }
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            @NonNull String[] permissions,
            @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PK_RUNTIME_PERM_REQUEST_CODE || requestCode == PK_WEBVIEW_PERM_REQUEST_CODE) {
            boolean allGranted = true;
            for (int result : grantResults) {
                if (result != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }
            if (requestCode == PK_WEBVIEW_PERM_REQUEST_CODE || pendingWebPermissionRequest != null) {
                resolvePendingWebPermissionRequest();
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
        public void setCallAudioMode(boolean active, boolean speakerOn) {
            runOnUiThread(() -> applyCallAudioMode(active, speakerOn));
        }

        @JavascriptInterface
        public void startCallForegroundService(String title, String body, boolean isVideo) {
            runOnUiThread(() -> {
                try {
                    // Android 14+ requires RECORD_AUDIO (and CAMERA for video) before starting call FGS
                    if (!hasPermission(Manifest.permission.RECORD_AUDIO)) return;
                    boolean allowVideoFgs = isVideo && hasPermission(Manifest.permission.CAMERA);
                    Intent svcIntent = new Intent(MainActivity.this, PkCallForegroundService.class);
                    svcIntent.putExtra("title", title != null ? title : "PK Chat Call Active");
                    svcIntent.putExtra("body", body != null ? body : "Tap to return to your PK Chat call.");
                    svcIntent.putExtra("isVideo", allowVideoFgs);
                    ContextCompat.startForegroundService(MainActivity.this, svcIntent);
                } catch (Exception ignored) {
                    // Keep active WebRTC call running even if OEM blocks FGS
                }
            });
        }

        @JavascriptInterface
        public void stopCallForegroundService() {
            runOnUiThread(() -> {
                try {
                    Intent svcIntent = new Intent(MainActivity.this, PkCallForegroundService.class);
                    stopService(svcIntent);
                } catch (Exception ignored) {
                    // Non-fatal
                }
            });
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
