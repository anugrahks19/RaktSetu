
package org.raktsetu.app;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.animation.LinearInterpolator;
import android.webkit.CookieManager;
import android.webkit.HttpAuthHandler;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.net.URI;
import java.util.ArrayList;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String USB_ORIGIN = "http://localhost:3000";
    private static final String BLOOD_CENTRE_DIRECTORY = "https://www.eraktkosh.mohfw.gov.in/eraktkoshPortal/";
    private static final long CONNECT_TIMEOUT_MS = 12_000;
    private static final String APP_SCHEME = "raktsetu-app";
    private static final int PICK_AUDIO = 101;
    private static final int RECOGNIZE_SPEECH = 102;
    private static final int BACKGROUND = Color.rgb(255, 250, 248);
    private static final int ACCENT = Color.rgb(133, 26, 57);

    private WebView web;
    private LinearLayout connectionPanel;
    private ScrollView connectionScreen;
    private TextView connectionMessage;
    private View loading;
    private TextView loadingMessage;
    private CharSequence[] loadingMessages;
    private ValueAnimator loadingAnimation;
    private int loadingMessageIndex;
    private final Runnable nextLoadingMessage = new Runnable() {
        @Override
        public void run() {
            loadingMessageIndex = (loadingMessageIndex + 1) % loadingMessages.length;
            loadingMessage.setText(loadingMessages[loadingMessageIndex]);
            loading.postDelayed(this, 2500);
        }
    };
    private SharedPreferences preferences;
    private URI origin;
    private boolean pageFailed;
    private boolean clearHistoryOnCommit;
    private String speechId;
    private TextToSpeech voiceOutput;
    private boolean voiceReady;
    private String pendingPrompt;
    private String pendingLanguage;
    private AlertDialog pilotDialog;
    private ValueCallback<Uri[]> selectedFile;
    private final Runnable connectionTimeout = () -> {
        web.stopLoading();
        showConnectionFailure(R.string.connection_unavailable);
    };

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        if (BuildConfig.DEBUG) {
            preferences = getSharedPreferences("connection", MODE_PRIVATE);
            origin = parseOrigin(preferences.getString("origin", USB_ORIGIN));
            if (origin == null) origin = URI.create(USB_ORIGIN);
        } else {
            origin = URI.create(BuildConfig.APP_ORIGIN);
        }
        createContent();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack
            );
        }
        if (state == null || web.restoreState(state) == null) connect(extractSharedText(getIntent()));
        else {
            startLoading();
            web.postDelayed(connectionTimeout, CONNECT_TIMEOUT_MS);
            String shared = extractSharedText(getIntent());
            if (shared != null) connect(shared);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String shared = extractSharedText(intent);
        if (shared != null) connect(shared);
    }

    private static String extractSharedText(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
        if (!"text/plain".equals(intent.getType())) return null;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) return null;
        String trimmed = text.trim();
        return trimmed.isEmpty() ? null : trimmed.substring(0, Math.min(trimmed.length(), 3000));
    }

    private void createContent() {
        FrameLayout main = new FrameLayout(this);
        main.setBackgroundColor(BACKGROUND);
        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        web.setVisibility(View.INVISIBLE);
        main.addView(web, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout splash = new LinearLayout(this);
        splash.setOrientation(LinearLayout.VERTICAL);
        splash.setGravity(Gravity.CENTER);
        splash.setPadding(dp(24), dp(24), dp(24), dp(24));
        splash.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{Color.rgb(57, 19, 43), Color.rgb(20, 7, 15)}));
        LoadingFlow flow = new LoadingFlow(this);
        splash.addView(flow, new LinearLayout.LayoutParams(dp(260), dp(182)));
        loadingAnimation = ValueAnimator.ofFloat(0, 1);
        loadingAnimation.addUpdateListener(animator -> flow.setPhase((float) animator.getAnimatedValue()));
        loadingAnimation.setDuration(2900);
        loadingAnimation.setRepeatCount(ValueAnimator.INFINITE);
        loadingAnimation.setInterpolator(new LinearInterpolator());

        TextView loadingTitle = new TextView(this);
        loadingTitle.setText(R.string.connection_loading);
        loadingTitle.setTextColor(Color.rgb(255, 245, 242));
        loadingTitle.setTypeface(null, Typeface.BOLD);
        loadingTitle.setTextSize(26);
        loadingTitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLayout = new LinearLayout.LayoutParams(-1, -2);
        titleLayout.topMargin = dp(8);
        splash.addView(loadingTitle, titleLayout);
        loadingMessage = new TextView(this);
        loadingMessages = getResources().getTextArray(R.array.connection_loading_messages);
        loadingMessage.setTextColor(Color.rgb(236, 188, 201));
        loadingMessage.setTextSize(15);
        loadingMessage.setGravity(Gravity.CENTER);
        splash.addView(loadingMessage, new LinearLayout.LayoutParams(-1, -2));
        main.addView(splash, new FrameLayout.LayoutParams(-1, -1));
        loading = splash;

        connectionPanel = new LinearLayout(this);
        connectionPanel.setOrientation(LinearLayout.VERTICAL);
        connectionPanel.setGravity(Gravity.CENTER_HORIZONTAL);
        connectionPanel.setPadding(dp(28), dp(24), dp(28), dp(24));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.raktsetu_icon);
        connectionPanel.addView(logo, new LinearLayout.LayoutParams(dp(56), dp(56)));
        TextView title = new TextView(this);
        title.setText(BuildConfig.DEBUG ? R.string.connection_title : R.string.service_unavailable);
        title.setTextColor(ACCENT);
        title.setTypeface(null, Typeface.BOLD);
        title.setTextSize(25);
        title.setGravity(Gravity.CENTER);
        addPanelView(title, 16);
        connectionMessage = new TextView(this);
        connectionMessage.setTextSize(15);
        connectionMessage.setTextColor(Color.rgb(85, 64, 74));
        connectionMessage.setGravity(Gravity.CENTER);
        addPanelView(connectionMessage, 8);
        Button retry = new Button(this);
        retry.setText(R.string.connection_retry);
        retry.setOnClickListener(view -> connect());
        addPanelView(retry, 16);
        if (BuildConfig.DEBUG) {
            Button change = new Button(this);
            change.setText(R.string.connection_change);
            change.setOnClickListener(view -> changeConnection());
            addPanelView(change, 6);
        } else {
            Button directory = new Button(this);
            directory.setText(R.string.connection_blood_centre);
            directory.setOnClickListener(view -> openIntent(
                new Intent(Intent.ACTION_VIEW, Uri.parse(BLOOD_CENTRE_DIRECTORY))
            ));
            addPanelView(directory, 6);
            Button emergency = new Button(this);
            emergency.setText(R.string.connection_emergency);
            emergency.setOnClickListener(view -> openIntent(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))));
            addPanelView(emergency, 6);
        }
        connectionScreen = new ScrollView(this);
        connectionScreen.addView(connectionPanel, new ScrollView.LayoutParams(-1, -2));
        connectionScreen.setVisibility(View.GONE);
        FrameLayout.LayoutParams panelLayout = new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER);
        main.addView(connectionScreen, panelLayout);
        setContentView(main);

        WebSettings settings = web.getSettings();
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " RaktSetuAndroid/1 RaktSetuSpeechOutput/1"
            + (BuildConfig.DEBUG ? " RaktSetuDeveloper/1" : ""));
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new TrustedNavigation());
        web.setWebChromeClient(new AppChrome());
    }

    private void addPanelView(View view, int top) {
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = dp(top);
        connectionPanel.addView(view, layout);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private void connect() {
        connect(null);
    }

    private void connect(String sharedText) {
        pageFailed = false;
        connectionScreen.setVisibility(View.GONE);
        startLoading();
        web.setVisibility(View.INVISIBLE);
        web.removeCallbacks(connectionTimeout);
        web.postDelayed(connectionTimeout, CONNECT_TIMEOUT_MS);
        String target = origin.toString() + "/";
        if (sharedText != null) {
            target = origin.toString() + "/request/new?mode=upload&text=" + Uri.encode(sharedText);
        }
        web.loadUrl(target);
    }

    private void showConnectionFailure(int message) {
        pageFailed = true;
        web.removeCallbacks(connectionTimeout);
        web.setVisibility(View.INVISIBLE);
        stopLoading();
        String guidance = getString(BuildConfig.DEBUG ? R.string.connection_body : R.string.service_unavailable_body);
        connectionMessage.setText(BuildConfig.DEBUG ? getString(message) + "\n\n" + guidance : guidance);
        connectionScreen.setVisibility(View.VISIBLE);
    }

    private void startLoading() {
        loading.setVisibility(View.VISIBLE);
        loading.removeCallbacks(nextLoadingMessage);
        loadingMessageIndex = 0;
        loadingMessage.setText(loadingMessages[0]);
        loading.postDelayed(nextLoadingMessage, 2500);
        if (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled()) loadingAnimation.start();
    }

    private void stopLoading() {
        loading.removeCallbacks(nextLoadingMessage);
        loadingAnimation.cancel();
        loading.setVisibility(View.GONE);
    }

    private static URI parseOrigin(String text) {
        try {
            URI entry = URI.create(text.trim());
            String scheme = entry.getScheme();
            String host = entry.getHost();
            String path = entry.getRawPath();
            if (scheme == null || host == null || entry.getRawUserInfo() != null
                    || entry.getRawQuery() != null || entry.getRawFragment() != null
                    || (path != null && !path.isEmpty() && !path.equals("/"))
                    || entry.getPort() == 0 || entry.getPort() > 65535) return null;
            scheme = scheme.toLowerCase(Locale.ROOT);
            host = host.toLowerCase(Locale.ROOT);
            boolean usb = scheme.equals("http") && (host.equals("localhost") || host.equals("127.0.0.1"));
            if (!usb && !scheme.equals("https")) return null;
            int port = entry.getPort();
            if ((scheme.equals("https") && port == 443) || (scheme.equals("http") && port == 80)) port = -1;
            return URI.create(scheme + "://" + host + (port < 0 ? "" : ":" + port));
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    private boolean isTrusted(Uri url) {
        if (url == null || url.getUserInfo() != null) return false;
        String expectedScheme = origin.getScheme();
        if (!expectedScheme.equalsIgnoreCase(url.getScheme()) || !origin.getHost().equalsIgnoreCase(url.getHost())) return false;
        int defaultPort = expectedScheme.equals("https") ? 443 : 80;
        int expectedPort = origin.getPort() < 0 ? defaultPort : origin.getPort();
        int actualPort = url.getPort() < 0 ? defaultPort : url.getPort();
        return expectedPort == actualPort;
    }

    private boolean pageIsTrusted() {
        return web.getUrl() != null && isTrusted(Uri.parse(web.getUrl()));
    }

    private void changeConnection() {
        EditText address = new EditText(this);
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setHint(R.string.connection_hint);
        address.setContentDescription(getString(R.string.connection_hint));
        address.setText(origin.toString());
        FrameLayout field = new FrameLayout(this);
        field.setPadding(dp(24), dp(8), dp(24), 0);
        field.addView(address, new FrameLayout.LayoutParams(-1, -2));
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(R.string.connection_change)
            .setView(field)
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(R.string.connection_usb, (box, which) -> setOrigin(URI.create(USB_ORIGIN)))
            .setPositiveButton(R.string.connection_save, null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            URI selected = parseOrigin(address.getText().toString());
            if (selected == null) address.setError(getString(R.string.connection_invalid));
            else {
                dialog.dismiss();
                setOrigin(selected);
            }
        }));
        dialog.show();
    }

    private void setOrigin(URI next) {
        if (!origin.equals(next)) {
            origin = next;
            preferences.edit().putString("origin", next.toString()).apply();
            clearHistoryOnCommit = true;
        }
        connect();
    }

    private final class TrustedNavigation extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!request.isForMainFrame()) return !isTrusted(url);
            if (isTrusted(url)) return false;
            if (!pageIsTrusted()) return true;
            String scheme = url.getScheme();
            if (APP_SCHEME.equals(scheme) && !request.isRedirect()) {
                handleAppCommand(url);
            } else if (request.hasGesture() && "https".equalsIgnoreCase(scheme)) {
                openIntent(new Intent(Intent.ACTION_VIEW, url));
            } else if (request.hasGesture() && "tel".equalsIgnoreCase(scheme)
                       && url.getSchemeSpecificPart().matches("[+0-9]{2,20}")) {
                openIntent(new Intent(Intent.ACTION_DIAL, url));
            }
            return true;
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            if (!isTrusted(Uri.parse(url)) || pageFailed) return;
            view.removeCallbacks(connectionTimeout);
            view.setVisibility(View.VISIBLE);
            stopLoading();
            if (clearHistoryOnCommit) {
                view.clearHistory();
                clearHistoryOnCommit = false;
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && isTrusted(request.getUrl())) showConnectionFailure(R.string.connection_unavailable);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 500) showConnectionFailure(R.string.connection_unavailable);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (isTrusted(Uri.parse(error.getUrl()))) showConnectionFailure(R.string.connection_tls);
        }

        @Override
        public void onReceivedHttpAuthRequest(WebView view, HttpAuthHandler handler, String host, String realm) {
            if (!"https".equals(origin.getScheme()) || !origin.getHost().equalsIgnoreCase(host)
                    || !"RaktSetu private pilot".equals(realm) || pilotDialog != null) {
                handler.cancel();
                return;
            }
            view.removeCallbacks(connectionTimeout);
            EditText password = new EditText(MainActivity.this);
            password.setSingleLine(true);
            password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            password.setHint(R.string.pilot_password);
            FrameLayout field = new FrameLayout(MainActivity.this);
            field.setPadding(dp(24), dp(8), dp(24), 0);
            field.addView(password, new FrameLayout.LayoutParams(-1, -2));
            pilotDialog = new AlertDialog.Builder(MainActivity.this)
                .setTitle(R.string.pilot_title)
                .setMessage(R.string.pilot_body)
                .setView(field)
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> cancelPilotSignIn(handler))
                .setPositiveButton(R.string.pilot_sign_in, (dialog, which) -> {
                    pilotDialog = null;
                    view.postDelayed(connectionTimeout, CONNECT_TIMEOUT_MS);
                    handler.proceed("pilot", password.getText().toString());
                })
                .setOnCancelListener(dialog -> cancelPilotSignIn(handler))
                .create();
            pilotDialog.show();
        }
    }

    private void cancelPilotSignIn(HttpAuthHandler handler) {
        pilotDialog = null;
        handler.cancel();
        showConnectionFailure(R.string.connection_unavailable);
    }

    private final class AppChrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            request.deny();
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result, FileChooserParams params) {
            if (!pageIsTrusted()) {
                result.onReceiveValue(null);
                return true;
            }
            if (selectedFile != null) selectedFile.onReceiveValue(null);
            selectedFile = result;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .setType("audio/*")
                .addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(Intent.createChooser(picker, getString(R.string.chooser_title)), PICK_AUDIO);
            } catch (ActivityNotFoundException error) {
                selectedFile = null;
                result.onReceiveValue(null);
                showUnavailable();
            }
            return true;
        }
    }

    private void handleAppCommand(Uri command) {
        String action = command.getHost();
        if (BuildConfig.DEBUG && "connection".equals(action)) {
            changeConnection();
        } else if ("speech".equals(action)) {
            String id = command.getQueryParameter("id");
            String language = command.getQueryParameter("lang");
            if (id != null && id.matches("[a-f0-9-]{36}") && language != null && language.matches("en-IN|hi-IN|ml-IN")) {
                recognize(id, language);
            }
        } else if ("speak".equals(action)) {
            String text = command.getQueryParameter("text");
            String language = command.getQueryParameter("lang");
            if (text != null && !text.trim().isEmpty() && text.length() <= 800
                    && language != null && language.matches("en-IN|hi-IN|ml-IN")) {
                speakPrompt(text, language);
            }
        } else if ("share".equals(action)) {
            String rawLink = command.getQueryParameter("url");
            String text = command.getQueryParameter("text");
            if (rawLink == null || rawLink.length() > 512 || text == null || text.length() > 1500) return;
            Uri link = Uri.parse(rawLink);
            String fragment = link.getFragment();
            if (!isTrusted(link) || !"/share".equals(link.getPath()) || link.getQuery() != null
                    || fragment == null || !fragment.matches("[A-Za-z0-9_-]{43}")) return;
            Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, text + "\n" + rawLink);
            openIntent(Intent.createChooser(share, getString(R.string.share_title)));
        }
    }

    private void recognize(String id, String language) {
        if (speechId != null) {
            reportSpeech(id, "busy", "");
            return;
        }
        pendingPrompt = null;
        if (voiceReady) voiceOutput.stop();
        speechId = id;
        Intent recognizer = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        try {
            startActivityForResult(recognizer, RECOGNIZE_SPEECH);
        } catch (ActivityNotFoundException | SecurityException error) {
            speechId = null;
            reportSpeech(id, "unavailable", "");
        }
    }

    private void speakPrompt(String text, String language) {
        pendingPrompt = text;
        pendingLanguage = language;
        if (voiceReady) {
            playPendingPrompt();
        } else if (voiceOutput == null) {
            voiceOutput = new TextToSpeech(this, status -> runOnUiThread(() -> {
                if (isDestroyed() || voiceOutput == null) return;
                if (status != TextToSpeech.SUCCESS) {
                    voiceOutput.shutdown();
                    voiceOutput = null;
                    pendingPrompt = null;
                    return;
                }
                voiceReady = true;
                playPendingPrompt();
            }));
        }
    }

    private void playPendingPrompt() {
        if (pendingPrompt == null || speechId != null) return;
        String text = pendingPrompt;
        pendingPrompt = null;
        if (voiceOutput.setLanguage(Locale.forLanguageTag(pendingLanguage)) >= TextToSpeech.LANG_AVAILABLE) {
            voiceOutput.speak(text, TextToSpeech.QUEUE_FLUSH, null, "raktsetu-prompt");
        }
    }

    private void reportSpeech(String id, String status, String transcript) {
        if (!pageIsTrusted()) return;
        JSONObject detail = new JSONObject();
        try {
            detail.put("id", id);
            detail.put("status", status);
            detail.put("transcript", transcript);
        } catch (JSONException error) {
            return;
        }
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('raktsetu:android-speech',{detail:" + detail + "}))", null);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_AUDIO && selectedFile != null) {
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            selectedFile.onReceiveValue(uri != null && "content".equals(uri.getScheme()) && pageIsTrusted() ? new Uri[] {uri} : null);
            selectedFile = null;
        } else if (request == RECOGNIZE_SPEECH && speechId != null) {
            String id = speechId;
            speechId = null;
            ArrayList<String> results = result == RESULT_OK && data != null
                ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            String transcript = results == null || results.isEmpty() ? "" : results.get(0).trim();
            if (!transcript.isEmpty() && transcript.length() <= 3000) reportSpeech(id, "ok", transcript);
            else reportSpeech(id, result == RESULT_CANCELED ? "cancelled" : "empty", "");
        }
    }

    private void openIntent(Intent intent) {
        try { startActivity(intent); }
        catch (ActivityNotFoundException | SecurityException error) { showUnavailable(); }
    }

    private void showUnavailable() {
        Toast.makeText(this, R.string.external_unavailable, Toast.LENGTH_SHORT).show();
    }

    private void goBack() {
        if (!pageFailed && web.canGoBack()) {
            var history = web.copyBackForwardList();
            var previous = history.getItemAtIndex(history.getCurrentIndex() - 1);
            if (previous != null && isTrusted(Uri.parse(previous.getUrl()))) {
                web.goBack();
                return;
            }
        }
        finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override
    protected void onDestroy() {
        stopLoading();
        if (voiceOutput != null) {
            voiceOutput.shutdown();
            voiceOutput = null;
        }
        if (selectedFile != null) selectedFile.onReceiveValue(null);
        if (pilotDialog != null) pilotDialog.dismiss();
        web.removeCallbacks(connectionTimeout);
        web.destroy();
        super.onDestroy();
    }
}
