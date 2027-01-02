package org.superstation.tv;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

/**
 * The whole app: a full-screen WebView that opens your server's address, asked for once and remembered.
 * Everything you see after that is the server's own pages, exactly as in a browser.
 *
 *  - The remote's arrows and OK reach the page as arrow keys and Enter; Back is handed to the page as the "back"
 *    key TVs send (the page closes a menu, goes back, or, at Home, leaves the app through TvApp.exit()).
 *  - Menu is the page's too: the options of what's picked, the player's settings. Holding Menu, or Back, asks for the
 *    server's address again.
 *  - While something plays, the page has the screen kept on (TvApp.keepScreenOn).
 *  - A server that doesn't answer is looked for again by itself: a box just switched on opens this before its network is up.
 *  - A video made full screen by the page is shown full screen.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "app";
    private static final String KEY_SERVER = "server";
    private static final long AGAIN_MS = 5000;
    private static final long SLOW_MS = 10000;

    private FrameLayout root;
    private WebView web;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean asking;
    private AlertDialog question;     // …and its box, while the address is asked for
    private EditText questionBox;
    private boolean questionLost;     // …because the server didn't answer: gone by itself once it does
    private boolean failed;           // the server didn't answer when its page was last opened
    private long goneAt;              // when the page's own process last went
    private final Handler later = new Handler(Looper.getMainLooper());
    private final Runnable again = this::lookAgain;
    // (A server that's switched off doesn't refuse, it says nothing: the screen stayed black for minutes, without a word.)
    private final Runnable slow = () -> askAddress(getString(R.string.err_unreachable, server()), true);

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(11, 13, 18));
        setContentView(root);
        makeWeb();

        // (restoreState gives null when there was nothing to restore, e.g. the app was closed by the system while
        // the address was being asked for the first time: then start afresh rather than show an empty black screen.)
        if (saved == null || web.restoreState(saved) == null) {
            if (server().isEmpty()) askAddress(null, false); else open(server());
        }
    }

    /** The page's view, as this app needs it. (Made again when the page's process has gone: onRenderProcessGone.) */
    private void makeWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 13, 18));
        root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // (An https server with plain-http streams from a provider: allowed, as the page asks a desktop browser to.)
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // (So the pages know it's a TV and use their big, remote-friendly layout.)
        s.setUserAgentString(s.getUserAgentString() + " Android TV SuperstationTV/1.1");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "TvApp");
        // (A file to save — a film, a playlist: nothing happened at all.)
        web.setDownloadListener((url, agent, disposition, type, length) -> Toast.makeText(this, R.string.err_no_files, Toast.LENGTH_LONG).show());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return elsewhere(request.getUrl().toString());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return elsewhere(url); // (Android 5 and 6)
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // The server itself didn't answer (not one picture or stream of a page that did).
                if (request.isForMainFrame()) notThere(getString(R.string.err_unreachable, request.getUrl().toString()));
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                // (Android 5: the older form of the same.)
                if (Build.VERSION.SDK_INT < 23 && failingUrl != null && failingUrl.equals(view.getUrl())) notThere(getString(R.string.err_unreachable, failingUrl));
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                // (A proxy in front whose server isn't back yet: its error page stayed until somebody closed the app. The server's
                // own "Back in a moment", 503 as well, says that it goes on by itself: lib/front.js.)
                boolean own = false;
                if (response.getResponseHeaders() != null) for (String k : response.getResponseHeaders().keySet()) own = own || "X-Back-Soon".equalsIgnoreCase(k);
                if (request.isForMainFrame() && response.getStatusCode() >= 500 && !own) { failed = true; later.removeCallbacks(slow); soon(); }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                // (Said for the server itself: an empty page was all there was. A stream's or a picture's own is its own affair.)
                Uri at = Uri.parse(error.getUrl()), home = Uri.parse(server());
                if (at.getHost() != null && at.getHost().equalsIgnoreCase(home.getHost())) notThere(getString(R.string.err_certificate, server()));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                there();
            }

            @Override
            @TargetApi(23)
            public void onPageCommitVisible(WebView view, String url) {
                there(); // (its first lines, long before its last picture)
            }

            /** The page's process is gone: out of memory, mostly, on a small box. Left at that, Android ends the whole app. */
            @Override
            @TargetApi(26)
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                String at = view.getUrl();
                long now = SystemClock.elapsedRealtime();
                boolean twice = goneAt != 0 && now - goneAt < 60000;
                goneAt = now;
                if (view != web) return true;
                fullView = null;
                fullCallback = null;
                keepOn(false);
                root.removeAllViews();
                view.destroy();
                makeWeb();
                // (Where it was; from the start when that page did it again.)
                open(at == null || twice || !at.startsWith(server()) ? server() : at);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) { callback.onCustomViewHidden(); return; }
                fullView = view;
                fullCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                leaveFullScreen();
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Copy-protected channels, on the server's own pages: what a browser allows without asking. Nothing else.
                Uri home = Uri.parse(server());
                for (String what : request.getResources()) {
                    if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(what) && request.getOrigin().getHost() != null && request.getOrigin().getHost().equalsIgnoreCase(home.getHost())) {
                        request.grant(new String[] {PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID});
                        return;
                    }
                }
                request.deny();
            }
        });
        web.requestFocus();
    }

    /** The server's address, or "" when it hasn't been given yet. */
    private String server() {
        return prefs().getString(KEY_SERVER, "");
    }

    private void open(String url) {
        later.removeCallbacks(again);
        later.removeCallbacks(slow);
        failed = false;
        keepOn(false); // (the page before can't say it any more)
        web.loadUrl(url);
        if (Build.VERSION.SDK_INT >= 23) later.postDelayed(slow, SLOW_MS); // (before, there's no word when a page begins to show)
    }

    /** The server's page has come (again). */
    private void there() {
        if (failed) return;
        later.removeCallbacks(again);
        later.removeCallbacks(slow);
        web.setVisibility(fullView == null ? View.VISIBLE : View.GONE);
        if (question != null && questionLost && typed().equals(server())) question.dismiss();
        if (!asking) web.requestFocus();
    }

    /** The server didn't answer: says so, and goes on looking for it behind the question. */
    private void notThere(String message) {
        failed = true;
        later.removeCallbacks(slow);
        web.setVisibility(View.INVISIBLE); // (the browser's own error page, white)
        askAddress(message, true);
        soon();
    }

    private void soon() {
        later.removeCallbacks(again);
        later.postDelayed(again, AGAIN_MS);
    }

    private void lookAgain() {
        if (!failed || isFinishing() || server().isEmpty()) return;
        if (question != null && !typed().equals(server())) { soon(); return; } // (another one is being typed)
        open(server());
    }

    private String typed() {
        return questionBox == null ? "" : tidy(questionBox.getText().toString());
    }

    /** An address that isn't a web page — "Open in another app" gives one for VLC, MX Player… — goes to the app it's for. */
    private boolean elsewhere(String url) {
        if (url == null || url.matches("(?i)^(https?|about|blob|data|javascript):.*")) return false;
        try {
            Intent to = url.startsWith("intent:") ? Intent.parseUri(url, Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            // (Only what a browser would open for a page, never a part of an app that isn't meant for it.)
            to.addCategory(Intent.CATEGORY_BROWSABLE);
            to.setComponent(null);
            to.setSelector(null);
            startActivity(to);
        } catch (Exception e) {
            Toast.makeText(this, R.string.err_no_app, Toast.LENGTH_LONG).show();
        }
        return true;
    }

    /** The screen stays on, and the TV's screensaver away. */
    private void keepOn(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private void leaveFullScreen() {
        if (fullView == null) return;
        root.removeView(fullView);
        fullView = null;
        web.setVisibility(View.VISIBLE);
        if (fullCallback != null) fullCallback.onCustomViewHidden();
        fullCallback = null;
        web.requestFocus();
    }

    /** "192.168.1.20:8080" → "http://192.168.1.20:8080"; "" when it isn't an address. */
    static String tidy(String v) {
        v = v == null ? "" : v.trim();
        while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
        if (v.isEmpty()) return "";
        if (!v.matches("(?i)^https?://.*")) v = "http://" + v;
        return v.matches("(?i)^https?://[^\\s/?#]+(/\\S*)?$") ? v : "";
    }

    /** The one question this app asks: the server's address. (lost: because the server doesn't answer. There's no page to go back to then.) */
    private void askAddress(String message, boolean lost) {
        if (asking || isFinishing()) return;
        asking = true;
        final EditText box = new EditText(this);
        box.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        box.setSingleLine(true);
        box.setHint(R.string.ask_hint);
        box.setText(server());
        box.setSelection(box.getText().length());
        final boolean first = server().isEmpty(), leave = first || lost || failed;
        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle(R.string.ask_title)
                .setMessage(message != null ? message : getString(R.string.ask_message))
                .setView(box)
                .setCancelable(!first)
                .setPositiveButton(R.string.ask_open, (d, w) -> {
                    asking = false;
                    String url = tidy(box.getText().toString());
                    if (url.isEmpty()) { askAddress(getString(R.string.err_address), lost); return; }
                    prefs().edit().putString(KEY_SERVER, url).apply();
                    open(url);
                    web.requestFocus();
                })
                .setNegativeButton(leave ? R.string.ask_leave : android.R.string.cancel, (d, w) -> {
                    asking = false;
                    if (leave) finish();
                })
                .setOnCancelListener(d -> { asking = false; if (leave) finish(); });
        questionBox = box;
        questionLost = lost || failed;
        question = b.create();
        final AlertDialog mine = question;
        question.setOnDismissListener(d -> { if (question == mine) { question = null; questionBox = null; asking = false; } });
        question.show();
        box.requestFocus();
    }

    /** What the server's pages can ask of the app (nothing else is exposed). */
    private final class Bridge {
        /** Back was pressed at Home, twice: leave the app. */
        @JavascriptInterface
        public void exit() {
            runOnUiThread(MainActivity.this::finish);
        }

        /** Something plays (or no longer does): the screen stays on meanwhile. (web/js/player.js _wakeLock) */
        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(() -> keepOn(on));
        }

        /** Ask for the server's address again. */
        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(() -> askAddress(null, false));
        }
    }

    @Override
    public boolean onKeyLongPress(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK || keyCode == KeyEvent.KEYCODE_MENU) { askAddress(null, false); return true; }
        return super.onKeyLongPress(keyCode, event);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK || keyCode == KeyEvent.KEYCODE_MENU) { event.startTracking(); return true; } // (acted on when it's let go: holding it asks for the address)
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && event.isTracking() && !event.isCanceled()) {
            if (fullView != null) { leaveFullScreen(); return true; }
            // The app's pages get the key a TV browser would send for Back, and decide: close a menu, go back, or
            // leave (TvApp.exit()). Any other page (the sign-in page, an error) has nobody listening: back, or out.
            press(10009, "GoBack", () -> { if (web.canGoBack()) web.goBack(); else finish(); });
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_MENU && event.isTracking() && !event.isCanceled()) {
            press(93, "ContextMenu", () -> askAddress(null, false));
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    /** A key for the app's page; `nobody` is done when it isn't open (the sign-in page, another site). */
    private void press(int code, String key, Runnable nobody) {
        web.evaluateJavascript("(function(){if(!window.V||!window.V.router)return 'none';var t=document.activeElement||document.body,"
                + "e=document.createEvent('Event');e.initEvent('keydown',true,true);e.keyCode=" + code + ";e.which=" + code + ";e.key='" + key + "';"
                + "t.dispatchEvent(e);return 'app';})()", result -> {
                    if (result == null || !result.contains("app")) nobody.run();
                });
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (failed) { later.removeCallbacks(again); later.postDelayed(again, 500); } // (the box woke up)
    }

    @Override
    protected void onDestroy() {
        later.removeCallbacks(again);
        later.removeCallbacks(slow);
        if (question != null) question.dismiss();
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }
}
