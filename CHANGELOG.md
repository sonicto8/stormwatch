# Registo de alterações

Todas as alterações notáveis do STORMWATCH são documentadas neste ficheiro.
Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/).

## [1.1.0] — 2026-11-27

### Resiliência

- **Disjuntor de quota por anfitrião**: quando uma fonte externa devolve 429 (limite gratuito de utilização atingido), as chamadas seguintes falham instantaneamente durante uma pausa proporcional — as rotas servem de imediato a cache persistida, em vez de tornar cada pedido lento.
- **Re-tentativa única** com pausa de 700 ms para falhas transitórias (rede, 5xx, resposta inválida); erros de quota e timeouts não se repetem, para não desperdiçar cota nem ultrapassar a janela de espera do utilizador.
- **Stale-while-revalidate**: respostas servidas de cache disparam uma atualização em segundo plano; o pedido seguinte já traz dados frescos, sem que o utilizador faça nada.
- **Chaves de cache arredondadas** a 2 decimais (cerca de 1 km): leituras GPS vizinhas partilham a mesma entrada e a taxa de acerto da cache aumenta sem perda de precisão meteorológica.

### Interface

- **Banner de aviso de cache redesenhado**: tom informativo (não de erro), idade legível dos dados («há 12 min»), botão de fecho e auto-esconder ao fim de 20 s; volta a aparecer apenas se o texto mudar.
- **Degradação silenciosa**: cache com menos de 2 horas não mostra aviso algum — os dados são praticamente atuais.
- **Recuperação adaptativa**: com aviso ativo, o cliente tenta atualizar em ciclos curtos de 2 min; recuperada a fonte, o aviso desaparece e o ciclo regressa a 10 min.

### Geral

- Nome do pacote normalizado para `stormwatch` (antes `nextjs_tailwind_shadcn_ts`).
- Secção «Resiliência e dados em cache» no README.

## [1.0.0] — 2026-11

- Primeira versão pública: previsão 7 dias em tempo real (Open-Meteo), avisos oficiais do IPMA, radar de precipitação animado (RainViewer), qualidade do ar, assistente STORM AI, comunidade em tempo real, partilha de emergência por WhatsApp, PWA instalável com notificações push (iOS 16.4+) e tema claro/escuro.
