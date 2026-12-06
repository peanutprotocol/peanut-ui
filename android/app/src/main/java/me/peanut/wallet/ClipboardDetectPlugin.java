package me.peanut.wallet;

import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.view.textclassifier.TextClassifier;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * android twin of ios/App/App/ClipboardDetectPlugin.swift: metadata-only
 * clipboard checks that gate the deferred-link clipboard read
 * (src/utils/deferred-link.ts). reading the clip description shows no notice;
 * only the content read shows android 12+'s "pasted from your clipboard"
 * notice. on android 12+ the content is read only when the system classified
 * the clip as a probable url, so most unrelated text is never read; before
 * android 12 any text may be read, and that version shows no notice.
 */
@CapacitorPlugin(name = "ClipboardDetect")
public class ClipboardDetectPlugin extends Plugin {

    private static final float URL_CONFIDENCE = 0.5f;

    @PluginMethod
    public void hasStrings(PluginCall call) {
        resolve(call, isText(description()));
    }

    @PluginMethod
    public void hasProbableWebUrl(PluginCall call) {
        ClipDescription description = description();
        if (!isText(description)) {
            resolve(call, false);
            return;
        }
        // before android 12 a read shows no notice. from 12 on, an unclassified
        // clip (classifier off, still running, or text too long) is skipped: a
        // lost fallback beats a paste notice on an organic install
        boolean probable = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            probable = description.getClassificationStatus() == ClipDescription.CLASSIFICATION_COMPLETE
                    && description.getConfidenceScore(TextClassifier.TYPE_URL) >= URL_CONFIDENCE;
        }
        resolve(call, probable);
    }

    private ClipDescription description() {
        try {
            ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            return clipboard == null ? null : clipboard.getPrimaryClipDescription();
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean isText(ClipDescription description) {
        return description != null
                && (description.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN)
                        || description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML));
    }

    private static void resolve(PluginCall call, boolean value) {
        JSObject ret = new JSObject();
        ret.put("value", value);
        call.resolve(ret);
    }
}
