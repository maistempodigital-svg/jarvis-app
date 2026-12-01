# Jarvis AGK — app do celular e do computador

Mesmo Jarvis do painel (mesma tela, hologramas e agentes), agora como app próprio:

| Onde | Arquivo | Como instalar |
|---|---|---|
| Celular (Android) | `Jarvis-AGK-x.y.z.apk` | Baixar em **Releases** e abrir no celular |
| Computador (Windows) | `Jarvis-AGK-x.y.z.exe` | Baixar em **Releases** e abrir (não precisa instalar) |
| Qualquer navegador | link (etapa 2) | Abrir o link e entrar com login |

## Como funciona (etapa 1 — carcaça)
- **Tela:** `src/painel.html` é a tela do painel, sem mudanças. O script `scripts/montar-www.mjs` liga o motor nela.
- **Motor** (`src/motor/`): entrega as peças que o painel usava do Claude.ai:
  - `cerebro.js` — fala com a API do Claude (chave guardada no cofre do aparelho); faz o vai-e-volta das ferramentas.
  - `voz.js` + `nuvem.js` + `piper.js` — só vozes masculinas do Brasil: Microsoft (grátis; o app confere quais respondem), Google Chirp e ElevenLabs (com chave), Piper offline (Faber) de reserva; estilo Jarvis; voz por link (para a voz treinada do Adriano).
  - `gastos.js` — conta tokens do Claude e letras de voz por mês e mostra em Ajustes → Gastos (preços editáveis, teto com aviso).
  - `ouvir.js` — microfone: Android (Google), Chrome, Windows (Windows + H).
  - `cofre.js` — chaves criptografadas (Android Keystore / cofre do Windows).
  - `db.js` — dados no aparelho, no mesmo formato do painel (etapa 2: Supabase).
  - `conexoes.js` — Meta, WhatsApp e centrais: avisam que entram na etapa 2.
  - `atualizar.js` — atualização automática das telas sem reinstalar.
- **Windows** (`electron/`): janela + ícone perto do relógio, atalho Ctrl+Shift+J.
- **Montagem** (`.github/workflows/montar.yml`): a cada mudança monta APK + .exe e publica em Releases. Se der erro, o registro vai para o ramo `registros`.

## Segurança
- Nenhuma chave fica no código nem no GitHub: cada aparelho guarda a sua, criptografada.
- Nada é publicado, pago ou enviado sem aprovação do Adriano (regras do painel continuam valendo).

## Próximas etapas
2. Supabase (dados sincronizados + avisos na hora), link no navegador com login, conexões Meta/WhatsApp/HighLevel, conector do Claude.
3. Voz treinada do Adriano (gravação + treino grátis no Google Colab).
