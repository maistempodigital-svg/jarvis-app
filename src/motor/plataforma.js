// Onde o Jarvis está rodando: celular (Android, Capacitor), computador (Windows, Electron) ou navegador.
import { Capacitor } from "@capacitor/core";

export const ehAndroid = () => Capacitor.getPlatform() === "android";
export const ehPC = () => !!(window.jarvisPC && window.jarvisPC.ehPC);
export const nomePlataforma = () => (ehAndroid() ? "celular" : ehPC() ? "computador" : "navegador");
