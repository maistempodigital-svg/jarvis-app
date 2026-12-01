package com.agkvendas.ouvido;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

/** Ponte entre o leitor de notificações do WhatsApp e o app (lista de clientes, fila de mensagens, permissão). */
@CapacitorPlugin(name = "LeitorZap")
public class LeitorZapPlugin extends Plugin {

    private boolean aberto = false;

    @Override
    public void load() { LeitorZapService.plugin = this; aberto = true; }
    @Override
    protected void handleOnResume() { aberto = true; }
    @Override
    protected void handleOnPause() { aberto = false; }
    @Override
    protected void handleOnDestroy() { if (LeitorZapService.plugin == this) LeitorZapService.plugin = null; }

    boolean appAberto() { return aberto; }

    void novaMensagem(JSONObject msg) {
        try { notifyListeners("mensagem", JSObject.fromJSONObject(msg)); } catch (Exception ignorado) { }
    }

    private SharedPreferences prefs() { return getContext().getSharedPreferences(LeitorZapService.PREFS, Context.MODE_PRIVATE); }

    @PluginMethod
    public void estado(PluginCall call) {
        JSObject r = new JSObject();
        r.put("permitido", NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName()));
        call.resolve(r);
    }

    @PluginMethod
    public void abrirPermissao(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject("não consegui abrir a tela de permissão", "sem_ajuste"); }
    }

    /** definirClientes({ clientes: [{ id, nome, fones: [], nomes: [] }] }) */
    @PluginMethod
    public void definirClientes(PluginCall call) {
        JSArray cl = call.getArray("clientes", new JSArray());
        prefs().edit().putString("clientes", cl.toString()).apply();
        call.resolve();
    }

    /** pegarFila(): devolve as mensagens guardadas e limpa a fila. */
    @PluginMethod
    public void pegarFila(PluginCall call) {
        SharedPreferences p = prefs();
        String s = p.getString("fila", "[]");
        p.edit().putString("fila", "[]").apply();
        JSObject r = new JSObject();
        try { r.put("mensagens", new JSArray(new JSONArray(s).toString())); } catch (Exception e) { r.put("mensagens", new JSArray()); }
        call.resolve(r);
    }
}
