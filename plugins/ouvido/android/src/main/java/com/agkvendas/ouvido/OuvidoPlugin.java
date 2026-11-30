package com.agkvendas.ouvido;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * Ouvido do Jarvis.
 * Ouve o Adriano ENQUANTO o botão estiver apertado:
 *  - sem bipe (silencia os sons do sistema enquanto ouve);
 *  - não corta nas pausas (quando o Android encerra um trecho, recomeça sozinho e vai juntando o texto);
 *  - manda o texto ao vivo para a tela ("parcial") e o texto completo ao soltar ("parar").
 */
@CapacitorPlugin(name = "Ouvido", permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microfone") })
public class OuvidoPlugin extends Plugin {

    private final Handler principal = new Handler(Looper.getMainLooper());
    private SpeechRecognizer reconhecedor;
    private boolean ouvindo = false;
    private final StringBuilder juntado = new StringBuilder();
    private String parcialAtual = "";
    private PluginCall chamadaParar;
    private final int[] fluxosMudos = { AudioManager.STREAM_MUSIC, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_NOTIFICATION };
    private boolean silenciado = false;

    @PluginMethod
    public void disponivel(PluginCall call) {
        JSObject r = new JSObject();
        r.put("disponivel", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void iniciar(PluginCall call) {
        if (getPermissionState("microfone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microfone", call, "depoisDaPermissao");
            return;
        }
        comecar(call);
    }

    @PermissionCallback
    private void depoisDaPermissao(PluginCall call) {
        if (getPermissionState("microfone") == PermissionState.GRANTED) comecar(call);
        else call.reject("microfone recusado", "not_granted");
    }

    private void comecar(PluginCall call) {
        principal.post(() -> {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("reconhecimento de voz indisponível neste celular", "sem_reconhecimento"); return; }
                destruir();
                juntado.setLength(0);
                parcialAtual = "";
                ouvindo = true;
                silenciar(true);
                reconhecedor = SpeechRecognizer.createSpeechRecognizer(getContext());
                reconhecedor.setRecognitionListener(ouvinte);
                reconhecedor.startListening(intencao());
                call.resolve();
            } catch (Exception e) {
                ouvindo = false; silenciar(false);
                call.reject("não consegui ligar o microfone: " + e.getMessage(), "erro_microfone");
            }
        });
    }

    @PluginMethod
    public void parar(PluginCall call) {
        principal.post(() -> {
            if (!ouvindo && reconhecedor == null) { entregar(call); return; }
            ouvindo = false;
            chamadaParar = call;
            try { if (reconhecedor != null) reconhecedor.stopListening(); } catch (Exception ignored) {}
            // se o Android demorar a mandar o último pedaço, entrega o que já tem
            principal.postDelayed(() -> { if (chamadaParar != null) { PluginCall c = chamadaParar; chamadaParar = null; juntarParcial(); entregar(c); } }, 1500);
        });
    }

    @PluginMethod
    public void cancelar(PluginCall call) {
        principal.post(() -> { ouvindo = false; chamadaParar = null; destruir(); call.resolve(); });
    }

    private Intent intencao() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "pt-BR");
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        // espera mais nas pausas antes de encerrar o trecho
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 6000);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 6000);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 15000);
        if (Build.VERSION.SDK_INT >= 33) i.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
        return i;
    }

    private final RecognitionListener ouvinte = new RecognitionListener() {
        @Override public void onReadyForSpeech(Bundle b) { avisar("estado", "ouvindo"); }
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float db) { JSObject o = new JSObject(); o.put("nivel", db); notifyListeners("nivel", o); }
        @Override public void onBufferReceived(byte[] b) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int t, Bundle b) {}

        @Override public void onPartialResults(Bundle b) {
            String t = primeiro(b);
            if (t != null) { parcialAtual = t; JSObject o = new JSObject(); o.put("texto", textoAteAgora()); notifyListeners("parcial", o); }
        }

        @Override public void onResults(Bundle b) {
            String t = primeiro(b);
            if (t != null && !t.trim().isEmpty()) acrescentar(t); else juntarParcial();
            parcialAtual = "";
            seguirOuEntregar();
        }

        @Override public void onError(int erro) {
            // pausa longa ou nada entendido: só recomeça se o botão ainda estiver apertado
            juntarParcial();
            if (ouvindo && (erro == SpeechRecognizer.ERROR_NO_MATCH || erro == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || erro == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || erro == SpeechRecognizer.ERROR_CLIENT)) {
                principal.postDelayed(() -> recomecar(), erro == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 250 : 50);
                return;
            }
            if (ouvindo) { ouvindo = false; avisar("erro", "codigo " + erro); }
            seguirOuEntregar();
        }
    };

    private void seguirOuEntregar() {
        if (ouvindo) { recomecar(); return; }
        if (chamadaParar != null) { PluginCall c = chamadaParar; chamadaParar = null; entregar(c); }
    }

    private void recomecar() {
        if (!ouvindo) return;
        try {
            if (reconhecedor == null) { reconhecedor = SpeechRecognizer.createSpeechRecognizer(getContext()); reconhecedor.setRecognitionListener(ouvinte); }
            reconhecedor.cancel();
            reconhecedor.startListening(intencao());
        } catch (Exception e) {
            destruir();
            try { reconhecedor = SpeechRecognizer.createSpeechRecognizer(getContext()); reconhecedor.setRecognitionListener(ouvinte); reconhecedor.startListening(intencao()); }
            catch (Exception ignored) { ouvindo = false; }
        }
    }

    private void entregar(PluginCall c) {
        destruir();
        JSObject r = new JSObject();
        r.put("texto", juntado.toString().trim());
        c.resolve(r);
    }

    private void juntarParcial() { if (parcialAtual != null && !parcialAtual.trim().isEmpty()) { acrescentar(parcialAtual); parcialAtual = ""; } }
    private void acrescentar(String t) { if (juntado.length() > 0) juntado.append(' '); juntado.append(t.trim()); }
    private String textoAteAgora() { String base = juntado.toString().trim(); return (base + (parcialAtual.isEmpty() ? "" : (base.isEmpty() ? "" : " ") + parcialAtual)).trim(); }

    private static String primeiro(Bundle b) {
        if (b == null) return null;
        ArrayList<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return (l != null && !l.isEmpty()) ? l.get(0) : null;
    }

    private void avisar(String evento, String valor) { JSObject o = new JSObject(); o.put("valor", valor); notifyListeners(evento, o); }

    private void destruir() {
        try { if (reconhecedor != null) { reconhecedor.cancel(); reconhecedor.destroy(); } } catch (Exception ignored) {}
        reconhecedor = null;
        // devolve o som um pouco depois, para não tocar o bipe de fim
        principal.postDelayed(() -> { if (!ouvindo) silenciar(false); }, 600);
    }

    private void silenciar(boolean mudo) {
        if (mudo == silenciado) return;
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        for (int f : fluxosMudos) {
            try { am.adjustStreamVolume(f, mudo ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE, 0); } catch (Exception ignored) {}
        }
        silenciado = mudo;
    }

    @Override
    protected void handleOnDestroy() { ouvindo = false; destruir(); silenciar(false); }
}
