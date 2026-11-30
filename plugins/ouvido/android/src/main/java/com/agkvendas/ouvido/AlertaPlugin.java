package com.agkvendas.ouvido;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Avisos do Jarvis no Android:
 *  - "sininho": aviso fixo na barra com quantas pendências existem; tocar abre o Jarvis e ele fala;
 *  - "crítico": abre o Jarvis por cima de qualquer app (ou aviso em tela cheia), com som;
 *  - atalhos para as telas de permissão (aparecer sobre apps, tela cheia, bateria, notificações).
 */
@CapacitorPlugin(name = "Alerta")
public class AlertaPlugin extends Plugin {

    private static final String CANAL_PEND = "jarvis_pendencias";
    private static final String CANAL_CRIT = "jarvis_critico";
    private static final int ID_SININHO = 7001;
    private static final int ID_CRITICO = 7002;
    static final String EXTRA = "jarvis_acao";

    @Override
    public void load() { criarCanais(); }

    private void criarCanais() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel p = new NotificationChannel(CANAL_PEND, "Pendências do Jarvis", NotificationManager.IMPORTANCE_LOW);
        p.setDescription("Revisões, tarefas e trabalhos esperando você");
        p.setShowBadge(true);
        nm.createNotificationChannel(p);
        NotificationChannel c = new NotificationChannel(CANAL_CRIT, "Alertas críticos do Jarvis", NotificationManager.IMPORTANCE_HIGH);
        c.setDescription("Avaliação negativa, campanha parada, gasto disparado");
        c.enableVibration(true);
        c.setVibrationPattern(new long[] { 0, 400, 200, 400 });
        Uri som = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        c.setSound(som, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(c);
    }

    private Intent abrirApp(String acao) {
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
        if (i == null) i = new Intent();
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        i.putExtra(EXTRA, acao);
        return i;
    }

    private PendingIntent pendente(String acao, int codigo) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(getContext(), codigo, abrirApp(acao), flags);
    }

    private int icone() {
        int id = getContext().getResources().getIdentifier("ic_stat_jarvis", "drawable", getContext().getPackageName());
        if (id == 0) id = getContext().getApplicationInfo().icon;
        return id;
    }

    /** sininho({ quantidade, texto }) — quantidade 0 tira o aviso. */
    @PluginMethod
    public void sininho(PluginCall call) {
        int n = call.getInt("quantidade", 0);
        NotificationManagerCompat nm = NotificationManagerCompat.from(getContext());
        if (n <= 0) { nm.cancel(ID_SININHO); call.resolve(); return; }
        String texto = call.getString("texto", "Toque para o Jarvis te contar.");
        NotificationCompat.Builder b = new NotificationCompat.Builder(getContext(), CANAL_PEND)
            .setSmallIcon(icone())
            .setContentTitle("O Jarvis tem " + n + (n == 1 ? " informação" : " informações") + " para você")
            .setContentText(texto)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(texto))
            .setNumber(n)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pendente("pendencias", 1))
            .addAction(0, "Falar com o Jarvis", pendente("pendencias", 2));
        try { nm.notify(ID_SININHO, b.build()); call.resolve(); }
        catch (SecurityException e) { call.reject("sem permissão de notificação", "sem_permissao"); }
    }

    /** critico({ titulo, texto }) — abre o Jarvis por cima de tudo (se liberado) e mostra o alerta com som. */
    @PluginMethod
    public void critico(PluginCall call) {
        String titulo = call.getString("titulo", "Jarvis: informação crítica");
        String texto = call.getString("texto", "Toque para o Jarvis te contar.");
        PendingIntent abrir = pendente("critico", 3);
        NotificationCompat.Builder b = new NotificationCompat.Builder(getContext(), CANAL_CRIT)
            .setSmallIcon(icone())
            .setContentTitle(titulo)
            .setContentText(texto)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(texto))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(abrir)
            .setFullScreenIntent(abrir, true)
            .addAction(0, "Falar com o Jarvis", pendente("critico", 4));
        try { NotificationManagerCompat.from(getContext()).notify(ID_CRITICO, b.build()); } catch (SecurityException ignored) {}
        // com "aparecer sobre outros apps" liberado, o Jarvis abre na frente na hora
        boolean abriu = false;
        if (Build.VERSION.SDK_INT >= 23 && Settings.canDrawOverlays(getContext())) {
            try { getContext().startActivity(abrirApp("critico")); abriu = true; } catch (Exception ignored) {}
        }
        JSObject r = new JSObject(); r.put("abriuNaFrente", abriu); call.resolve(r);
    }

    /** Qual aviso abriu o app (e limpa, para não repetir). */
    @PluginMethod
    public void acaoPendente(PluginCall call) {
        JSObject r = new JSObject();
        Intent i = getActivity() != null ? getActivity().getIntent() : null;
        String a = i != null ? i.getStringExtra(EXTRA) : null;
        if (a != null) i.removeExtra(EXTRA);
        r.put("acao", a);
        call.resolve(r);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String a = intent != null ? intent.getStringExtra(EXTRA) : null;
        if (a != null) { intent.removeExtra(EXTRA); JSObject o = new JSObject(); o.put("acao", a); notifyListeners("acao", o, true); }
    }

    @PluginMethod
    public void estado(PluginCall call) {
        Context ctx = getContext();
        JSObject r = new JSObject();
        r.put("notificacoes", NotificationManagerCompat.from(ctx).areNotificationsEnabled());
        r.put("sobreApps", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx));
        boolean telaCheia = true;
        if (Build.VERSION.SDK_INT >= 34) { NotificationManager nm = ctx.getSystemService(NotificationManager.class); telaCheia = nm != null && nm.canUseFullScreenIntent(); }
        r.put("telaCheia", telaCheia);
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        r.put("bateria", Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())));
        call.resolve(r);
    }

    /** abrirAjuste({ tipo: "notificacoes" | "sobreApps" | "telaCheia" | "bateria" }) */
    @PluginMethod
    public void abrirAjuste(PluginCall call) {
        String tipo = call.getString("tipo", "notificacoes");
        String pkg = getContext().getPackageName();
        Intent i;
        switch (tipo) {
            case "sobreApps": i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + pkg)); break;
            case "telaCheia":
                i = Build.VERSION.SDK_INT >= 34 ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + pkg))
                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
                break;
            case "bateria": i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg)); break;
            default:
                i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                i.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { getContext().startActivity(i); call.resolve(); }
        catch (Exception e) {
            try { Intent d = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)); d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(d); call.resolve(); }
            catch (Exception e2) { call.reject("não consegui abrir os ajustes", "sem_ajuste"); }
        }
    }
}
