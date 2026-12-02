# Registo de alterações

Todas as alterações notáveis do STORMWATCH são documentadas neste ficheiro.
Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/).

## [1.3.0] — 2026-12-02

### Novas funcionalidades

- **Barra de favoritos com condições em tempo real**: as localidades favoritas do perfil aparecem como selos horizontais logo abaixo da barra superior, cada um com meteocon miniatura, nome e temperatura atual. Um toque troca a localização ativa sem abrir o diálogo de pesquisa. Os dados chegam num único pedido em lote à fonte permitida (novo endpoint `/api/weather/favorites`, cache de 10 minutos, chaves arredondadas a 2 decimais); sem favoritas, zero pedidos. Falha da fonte degrada em silêncio (selos sem temperatura).
- **Tendência de temperatura**: o hero mostra um selo discreto com a variação face à leitura há cerca de 3 horas («+1,3° nas últimas 3 h», «Estável desde 09h»), calculada sobre o histórico horário real da fonte.
- **Hoje vs ontem**: o selo «Máxima hoje» compara com o dia anterior do histórico real («Min. 10° · +1° que ontem (mais quente)») e o bloco de sensação mostra a máxima de ontem.
- **Panorama do fim de semana** no Planeador: cartões dedicados a Sábado e Domingo com nota de qualidade 0–100 (chuva prevista, probabilidade, vento, sol), justificação em português e destaque da melhor escolha para planos ao ar livre.

### Resiliência

- **Falhas de rede não se repetem**: falhas ao nível da ligação (DNS, ligação recusada, anfitrião inacessível) deixaram de ser re-tentadas dentro do mesmo pedido — repetir um anfitrião inacessível duplicava a espera sem qualquer ganho. Todas as rotas externas beneficiam.
- **Avisos IPMA dentro da janela do cliente**: quando a API do IPMA demora ou está inacessível, a rota responde em ≤ 10 s (antes podia ultrapassar 30 s): tentativa curta, cache caducada servida de imediato com revalidação em segundo plano, e segunda tentativa curta apenas quando não existe cache nenhuma.

### Interface

- **Entrada escalonada dos cartões do Início**: cada secção sobe 30 ms depois da anterior, numa leitura natural de cima para baixo.
- **Navegação refinada**: ponto ativo discreto sob o rótulo do separador (mobile) e à direita (desktop), com estado ativo mais nítido.
- **Hero polido**: temperatura com gradiente tipográfico e selos de detalhe com resposta ao toque/passageiro.

## [1.2.0] — 2026-12-02

### Novas funcionalidades

- **Cartão «Sol & Lua»**: arco solar do dia com a posição atual do sol entre o nascer e o pôr, duração da luz solar e variação face a ontem («o dia dura X min mais/menos»). A fase da lua é calculada localmente (motor `moon-sun`, determinístico, sem fonte externa) com disco lunar renderizado por geometria SVG e validado contra 7 âncoras astronómicas reais (eclipses de 2024–2025; erro inferior a 0,65 dias).
- **Partilhar condições atuais**: botão no hero que usa a Web Share API nativa (telemóvel) ou copia um resumo em português para a área de transferência (desktop), com confirmação visual «Partilhado»/«Copiado».
- **Barras de precipitação hora a hora**: sob a contagem decrescente de chuva, seis barras mostram quanto e quando pode chover nas próximas 6 horas (dados reais do Open-Meteo).
- **Bússola de vento**: a ficha do vento inclui agora uma rosa-dos-ventos com agulha a apontar para onde o vento sopra (direção + 180°), com rótulos cardiais.

### Interface

- **Barras de faixa térmica** nos próximos 7 dias: cada dia mostra uma barra gradiente (ciano→âmbar) posicionada entre o mínimo e o máximo da semana, à semelhança das melhores apps meteorológicas; o dia de hoje fica destacado.
- Cabeçalho do hero com localização («LISBOA · AGORA») para contexto imediato.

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
