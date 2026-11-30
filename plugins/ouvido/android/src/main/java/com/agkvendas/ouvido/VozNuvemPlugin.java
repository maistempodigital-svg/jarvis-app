package com.agkvendas.ouvido;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Voz neural da Microsoft (a mesma do "Ler em voz alta" do Edge), grátis e sem chave.
 * Não é um serviço oficial: se a Microsoft mudar ou bloquear, o app cai para a próxima voz e registra o erro.
 * Devolve o áudio (MP3) em base64 para a tela tocar.
 */
@CapacitorPlugin(name = "VozNuvem")
public class VozNuvemPlugin extends Plugin {

    private static final String TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final String VERSAO_CHROME = "143.0.3650.75";
    private static final String URL = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=" + TOKEN;
    private final OkHttpClient http = new OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build();

    private static String secMsGec() throws Exception {
        long seg = System.currentTimeMillis() / 1000L + 11644473600L;
        seg -= seg % 300;
        String ticks = Long.toString(seg) + "0000000"; // segundos → intervalos de 100 ns
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] h = md.digest((ticks + TOKEN).getBytes(StandardCharsets.US_ASCII));
        StringBuilder sb = new StringBuilder();
        for (byte b : h) sb.append(String.format("%02X", b));
        return sb.toString();
    }

    private static String agora() {
        SimpleDateFormat f = new SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date()) + " GMT+0000 (Coordinated Universal Time)";
    }

    private static String escapar(String t) {
        return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private static String muid() {
        byte[] b = new byte[16]; new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder(); for (byte x : b) sb.append(String.format("%02X", x)); return sb.toString();
    }

    /** microsoft({ texto, voz: "pt-BR-AntonioNeural", taxa: "+0%", tom: "+0Hz" }) → { audio: base64 mp3 } */
    @PluginMethod
    public void microsoft(final PluginCall call) {
        final String texto = call.getString("texto", "");
        final String voz = call.getString("voz", "pt-BR-AntonioNeural");
        final String taxa = call.getString("taxa", "+0%");
        final String tom = call.getString("tom", "+0Hz");
        if (texto.trim().isEmpty()) { call.reject("texto vazio", "vazio"); return; }
        final String maior = VERSAO_CHROME.split("\\.")[0];
        Request req;
        try {
            req = new Request.Builder()
                .url(URL + "&Sec-MS-GEC=" + secMsGec() + "&Sec-MS-GEC-Version=1-" + VERSAO_CHROME + "&ConnectionId=" + UUID.randomUUID().toString().replace("-", ""))
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + maior + ".0.0.0 Safari/537.36 Edg/" + maior + ".0.0.0")
                .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
                .header("Pragma", "no-cache").header("Cache-Control", "no-cache")
                .header("Accept-Language", "en-US,en;q=0.9")
                .header("Cookie", "muid=" + muid() + ";")
                .build();
        } catch (Exception e) { call.reject("erro ao preparar: " + e.getMessage(), "ms_preparo"); return; }

        final ByteArrayOutputStream audio = new ByteArrayOutputStream();
        final boolean[] terminou = { false };
        http.newWebSocket(req, new WebSocketListener() {
            @Override public void onOpen(WebSocket ws, Response r) {
                String ts = agora();
                ws.send("X-Timestamp:" + ts + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n"
                    + "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n");
                String ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='pt-BR'><voice name='" + voz + "'><prosody pitch='" + tom + "' rate='" + taxa + "' volume='+0%'>" + escapar(texto) + "</prosody></voice></speak>";
                ws.send("X-RequestId:" + UUID.randomUUID().toString().replace("-", "") + "\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:" + ts + "Z\r\nPath:ssml\r\n\r\n" + ssml);
            }
            @Override public void onMessage(WebSocket ws, String texto) {
                if (texto.contains("Path:turn.end")) {
                    terminou[0] = true; ws.close(1000, null);
                    if (audio.size() == 0) { call.reject("a Microsoft não devolveu áudio", "ms_vazio"); return; }
                    JSObject o = new JSObject(); o.put("audio", Base64.encodeToString(audio.toByteArray(), Base64.NO_WRAP)); call.resolve(o);
                }
            }
            @Override public void onMessage(WebSocket ws, ByteString bytes) {
                byte[] m = bytes.toByteArray();
                if (m.length < 2) return;
                int tam = ((m[0] & 0xff) << 8) | (m[1] & 0xff);
                if (tam + 2 > m.length) return;
                String cab = new String(m, 2, tam, StandardCharsets.UTF_8);
                if (cab.contains("Path:audio")) audio.write(m, 2 + tam, m.length - 2 - tam);
            }
            @Override public void onFailure(WebSocket ws, Throwable t, Response r) {
                if (terminou[0]) return;
                String cod = r != null ? " (" + r.code() + ")" : "";
                call.reject("voz da Microsoft indisponível" + cod + ": " + (t != null ? t.getMessage() : ""), "ms_falhou");
            }
            @Override public void onClosed(WebSocket ws, int code, String reason) {
                if (!terminou[0]) call.reject("a Microsoft fechou a conexão (" + code + ")", "ms_fechou");
            }
        });
    }
}
