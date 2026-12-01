package com.agkvendas.ouvido;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Leitor de notificações do Jarvis: lê SOMENTE as notificações do WhatsApp e do WhatsApp Business.
 * - Só guarda mensagens de quem é CLIENTE cadastrado no Jarvis (número ou nome); o resto é ignorado e nada é guardado.
 * - Não responde, não marca como lida, não mexe no WhatsApp: só lê o texto que aparece na notificação.
 * - Guarda numa fila local (no próprio celular) e avisa o app; o Jarvis pergunta ao Adriano o que fazer.
 */
public class LeitorZapService extends NotificationListenerService {

    static final String PREFS = "jarvis_zap";
    static final String CANAL = "jarvis_zap";
    static volatile LeitorZapPlugin plugin;
    private static final ArrayDeque<String> vistos = new ArrayDeque<>();
    private static final Pattern FONE = Pattern.compile("(\\d{10,15})");

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            String app = sbn.getPackageName();
            if (!"com.whatsapp".equals(app) && !"com.whatsapp.w4b".equals(app)) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle ex = n.extras;
            if (ex == null) return;
            boolean grupo = ex.getBoolean("android.isGroupConversation", false);
            String titulo = str(ex.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE));
            if (titulo.isEmpty()) titulo = str(ex.getCharSequence(Notification.EXTRA_TITLE));
            String texto = str(ex.getCharSequence(Notification.EXTRA_TEXT));
            String remetente = "";
            Parcelable[] msgs = ex.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (msgs != null && msgs.length > 0 && msgs[msgs.length - 1] instanceof Bundle) {
                Bundle ult = (Bundle) msgs[msgs.length - 1];
                String t = str(ult.getCharSequence("text"));
                if (!t.isEmpty()) texto = t;
                remetente = str(ult.getCharSequence("sender"));
            }
            if (texto.isEmpty() || titulo.isEmpty()) return;
            if (texto.matches("(?i).*(novas mensagens|new messages|verificando|checking for new).*") && texto.length() < 60) return;

            String fone = "";
            String fonte = (sbn.getTag() == null ? "" : sbn.getTag()) + " " + (Build.VERSION.SDK_INT >= 29 && n.getShortcutId() != null ? n.getShortcutId() : "");
            if (!fonte.contains("@g.us")) { Matcher m = FONE.matcher(fonte); if (m.find()) fone = m.group(1); }

            String chave = sbn.getKey() + "|" + texto.hashCode();
            synchronized (vistos) { if (vistos.contains(chave)) return; vistos.add(chave); while (vistos.size() > 80) vistos.poll(); }

            SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
            JSONObject cli = acharCliente(p, titulo, fone, grupo ? remetente : "");
            if (cli == null) return; // não é cliente: não guarda nada

            JSONObject msg = new JSONObject();
            msg.put("cliente", cli.optString("id"));
            msg.put("nome", cli.optString("nome"));
            msg.put("contato", titulo);
            msg.put("remetente", remetente);
            msg.put("grupo", grupo);
            msg.put("texto", texto.length() > 1500 ? texto.substring(0, 1500) : texto);
            msg.put("app", "com.whatsapp.w4b".equals(app) ? "WhatsApp Business" : "WhatsApp");
            msg.put("quando", System.currentTimeMillis());

            JSONArray fila = new JSONArray(p.getString("fila", "[]"));
            fila.put(msg);
            JSONArray nova = new JSONArray();
            for (int i = Math.max(0, fila.length() - 300); i < fila.length(); i++) nova.put(fila.get(i));
            p.edit().putString("fila", nova.toString()).apply();

            LeitorZapPlugin pl = plugin;
            if (pl != null && pl.appAberto()) pl.novaMensagem(msg);
            else avisar(cli.optString("nome"), texto);
        } catch (Exception ignorado) { }
    }

    private void avisar(String nome, String texto) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CANAL) == null) {
                NotificationChannel c = new NotificationChannel(CANAL, "WhatsApp dos clientes", NotificationManager.IMPORTANCE_DEFAULT);
                c.setDescription("O Jarvis avisa quando um cliente manda mensagem");
                nm.createNotificationChannel(c);
            }
            Intent abrir = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (abrir == null) return;
            abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            abrir.putExtra(AlertaPlugin.EXTRA, "zap");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, 7301, abrir, flags);
            String curto = texto.length() > 90 ? texto.substring(0, 90) + "…" : texto;
            NotificationCompat.Builder b = new NotificationCompat.Builder(this, CANAL)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("WhatsApp de " + nome)
                .setContentText(curto + " · Toque para o Jarvis ver se precisa de ação")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(curto + "\nToque para o Jarvis ver se precisa de ação."))
                .setAutoCancel(true)
                .setContentIntent(pi);
            nm.notify(7300 + Math.abs(nome.hashCode() % 90), b.build());
        } catch (Exception ignorado) { }
    }

    /** Cliente pelo número (últimos 8 dígitos) ou pelo nome do contato / nomes extras cadastrados. */
    static JSONObject acharCliente(SharedPreferences p, String titulo, String fone, String remetente) {
        try {
            JSONArray cl = new JSONArray(p.getString("clientes", "[]"));
            String t = norm(titulo), r = norm(remetente);
            String f8 = fone.length() >= 8 ? fone.substring(fone.length() - 8) : "";
            String tDig = titulo.replaceAll("\\D", "");
            String t8 = tDig.length() >= 8 ? tDig.substring(tDig.length() - 8) : "";
            for (int i = 0; i < cl.length(); i++) {
                JSONObject c = cl.getJSONObject(i);
                JSONArray fones = c.optJSONArray("fones");
                if (fones != null) for (int k = 0; k < fones.length(); k++) {
                    String d = fones.optString(k).replaceAll("\\D", "");
                    if (d.length() < 8) continue;
                    String d8 = d.substring(d.length() - 8);
                    if (d8.equals(f8) || d8.equals(t8)) return c;
                }
            }
            for (int i = 0; i < cl.length(); i++) {
                JSONObject c = cl.getJSONObject(i);
                JSONArray nomes = c.optJSONArray("nomes");
                if (nomes == null) continue;
                for (int k = 0; k < nomes.length(); k++) {
                    String nm = norm(nomes.optString(k));
                    if (nm.length() < 4) continue;
                    if (t.equals(nm) || t.contains(nm) || nm.contains(t) && t.length() >= 4) return c;
                    if (!r.isEmpty() && (r.equals(nm) || r.contains(nm))) return c;
                }
            }
        } catch (Exception ignorado) { }
        return null;
    }

    static String norm(String s) {
        if (s == null) return "";
        String x = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase();
        return x.replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").trim();
    }

    private static String str(CharSequence c) { return c == null ? "" : c.toString().trim(); }
}
