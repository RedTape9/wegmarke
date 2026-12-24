package tech.redtape.wegmarke;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

/** Diktat und Vorlesen. Private Einträge werden ausschließlich mit der Erkennung auf dem Gerät verarbeitet. */
@CapacitorPlugin(name = "Voice", permissions = @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }))
public class VoicePlugin extends Plugin {
    private static final String LANGUAGE = "de-DE";
    private SpeechRecognizer recognizer;
    private PluginCall active;
    private final StringBuilder heard = new StringBuilder();
    private boolean stopping;
    private int silentRounds;
    private TextToSpeech tts;
    private boolean ttsReady;

    private boolean onDeviceAvailable() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod
    public void canListenOnDevice(PluginCall call) {
        call.resolve(new JSObject().put("value", onDeviceAvailable()));
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) requestPermissionForAlias("mic", call, "micAnswered");
        else begin(call);
    }

    @PermissionCallback
    private void micAnswered(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) begin(call);
        else call.reject("Das Mikrofon ist nicht freigegeben.");
    }

    private void begin(PluginCall call) {
        boolean onDevice = Boolean.TRUE.equals(call.getBoolean("onDevice", true));
        getActivity().runOnUiThread(() -> {
            if (active != null) { call.reject("Es läuft schon eine Aufnahme."); return; }
            if (onDevice) {
                // Kein Ausweichen auf eine Online-Erkennung.
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !onDeviceAvailable()) { call.reject("Dieses Gerät kann Sprache nicht ohne Internet erkennen."); return; }
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            } else {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("Auf diesem Gerät ist keine Spracherkennung eingerichtet."); return; }
                recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            }
            active = call;
            heard.setLength(0);
            stopping = false;
            silentRounds = 0;
            recognizer.setRecognitionListener(new Listener());
            recognizer.startListening(intent());
        });
    }

    private Intent intent() {
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, LANGUAGE);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            stopping = true;
            if (recognizer != null) recognizer.stopListening();
        });
        // Manche Erkenner melden sich nach dem Stoppen nicht mehr.
        getBridge().getWebView().postDelayed(() -> { if (stopping) finish(null); }, 4000);
        call.resolve();
    }

    private void finish(String error) {
        if (recognizer != null) { recognizer.destroy(); recognizer = null; }
        PluginCall call = active;
        active = null;
        stopping = false;
        if (call == null) return;
        String text = heard.toString().trim();
        if (error != null && text.isEmpty()) call.reject(error);
        else call.resolve(new JSObject().put("text", text));
    }

    private class Listener implements RecognitionListener {
        /** Die Erkennung endet nach jeder Sprechpause. Bis der Nutzer beendet, geht es weiter. */
        private void next() {
            if (stopping || silentRounds >= 2 || recognizer == null) finish(null);
            else recognizer.startListening(intent());
        }

        @Override public void onResults(Bundle results) {
            ArrayList<String> r = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (r != null && !r.isEmpty() && !r.get(0).trim().isEmpty()) { heard.append(r.get(0).trim()).append(' '); silentRounds = 0; }
            else silentRounds++;
            next();
        }

        @Override public void onError(int error) {
            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) { silentRounds++; next(); return; }
            if (stopping && error == SpeechRecognizer.ERROR_CLIENT) { finish(null); return; }
            // 12 und 13: Sprache nicht unterstützt oder noch nicht geladen (ab Android 12)
            if ((error == 12 || error == 13) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && recognizer != null) recognizer.triggerModelDownload(intent());
            finish(error == 12 || error == 13 ? "Deutsch fehlt noch für die Erkennung auf dem Gerät. Der Download wurde angestoßen, versuch es später noch einmal."
                : error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "Die Spracherkennung braucht gerade Internet."
                : "Die Spracherkennung hat nicht funktioniert.");
        }

        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onPartialResults(Bundle partialResults) {}
        @Override public void onEvent(int eventType, Bundle params) {}
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (tts == null) tts = new TextToSpeech(getContext(), status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (!ttsReady) { call.reject("Vorlesen ist auf diesem Gerät nicht eingerichtet."); return; }
            tts.setLanguage(Locale.GERMANY);
            say(text, call);
        });
        else if (!ttsReady) call.reject("Vorlesen startet noch.");
        else if (tts.isSpeaking()) { tts.stop(); call.resolve(); }
        else say(text, call);
    }

    private void say(String text, PluginCall call) {
        int max = TextToSpeech.getMaxSpeechInputLength() - 1;
        for (int i = 0; i < text.length(); i += max) tts.speak(text.substring(i, Math.min(text.length(), i + max)), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "w" + i);
        call.resolve();
    }

    @PluginMethod
    public void quiet(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (recognizer != null) recognizer.destroy();
        if (tts != null) tts.shutdown();
    }
}
