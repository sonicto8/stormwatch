# Registo de alterações

Todas as alterações notáveis do STORMWATCH são documentadas neste ficheiro.
Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/).

## [1.4.4] — 2026-12-04

### A qualidade do ar também nunca fica sem rede de segurança

- **Cache da área mais próxima para a qualidade do ar**: o mesmo mecanismo da previsão (v1.4.3) passa a proteger o cartão de qualidade do ar. Quando a fonte (que tem quota própria e esgotou hoje o limite diário) falha e não existe cache para a localização exata, o servidor procura a cache de ar mais próxima dentro de 20 km — raio mais apertado do que o da previsão, porque o ar varia mais localmente (tráfego, fontes pontuais). Responde com os dados e um aviso claro («Qualidade do ar da área mais próxima em cache (a X km) — a fonte externa falhou para esta localização; a atualização retoma automaticamente.»).
- A função de seleção passou a ser genérica (`forecast` / `air`), com um invólucro por fonte; a distância continua a ser calculada por haversine.

## [1.4.3] — 2026-12-04

### A previsão nunca devolve erro, mesmo no pior cenário

- **Cache da área mais próxima (última linha de defesa)**: até agora, se o Open-Meteo e o wttr.in falhassem em simultâneo e não existisse cache para a localização exata (primeira visita a uma cidade nova, por exemplo), a rota respondia 502 e o cartão ficava sem previsão. Agora, nesse cenário, o servidor procura no inventário persistido a cache de previsão mais próxima dentro de 40 km (sistemas meteorológicos têm escala sinótica — tempo a essa distância é praticamente o mesmo) e responde com ela e um aviso claro («Previsão da área mais próxima em cache (a X km) — as fontes externas falharam para esta localização; a atualização retoma automaticamente.»). Enquanto existir qualquer cache de previsão no servidor, a app nunca fica sem previsão.
- Em paralelo, a revalidação em segundo plano continua a tentar recuperar a fonte principal para a localização pedida — recuperada a fonte, os dados passam a ser os da localização exata sem intervenção.

### Testes

- Nova suite da cache de localização mais próxima (5 testes): seleção por distância (haversine), exclusão fora do raio, exclusão da chave exata e de chaves inválidas, tolerância a payloads corrompidos. Suite completa: 128 testes a passar.

## [1.4.2] — 2026-12-04

### Correção da falha de previsão em produção

- **Ambiente reconstruído**: as dependências tinham um especificador impossível (`@radix-ui/react-separator ^1.2.9` — a versão não existe no registo), o que impedia instalações frescas (`bun install` falhava e o servidor nem arrancava). Corrigido para `^1.1.7`, `bun.lock` regenerado com as entradas do Firebase que faltavam.
- **Base de dados recriada**: o ficheiro SQLite (`db/custom.db`) não existia — a lista de comentários devolvia erro 500 do Prisma. Recriada com `prisma db push` e validada (listar + publicar comentário).

### Resiliência

- **Pedidos em voo deduplicados (single-flight)**: pedidos simultâneos ao mesmo URL externo partilham agora uma única chamada real — a abertura da app dispara previsão, qualidade do ar e grelha em paralelo, e rajadas de clientes deixam de multiplicar o consumo da quota gratuita.
- **Re-tentativa rápida para falhas de rede transitórias**: falhas ao nível da ligação com menos de 400 ms (ligação recusada num instante, DNS em solavanco) são re-tentadas uma vez antes de abrir o disjuntor de 3 minutos. Num ambiente com saída de rede instável, cerca de 1 em cada 3 chamadas falhava de forma efémera e deixava o radar e a qualidade do ar indisponíveis sem motivo — agora recuperam sozinhas. Quota (429) e timeouts continuam sem re-tentativa.
- **TTL por fonte**: a qualidade do ar é atualizada pela fonte a cada hora — a sua cache passou de 10 para 60 minutos (dados igualmente corretos, ~6× menos chamadas a `air-quality-api.open-meteo.com`, cuja quota diária esgota facilmente em ambientes partilhados). Previsão, grelha e IPMA mantêm os 10 minutos.
- **Diagnóstico observável**: falhas a montante da qualidade do ar ficam registadas no servidor (`[air-quality] falha a montante: …`) em vez de se transformarem num 502 opaco.

### Interface

- Rodapé atualizado para «Cache inteligente (10–60 min)», refletindo os TTLs por fonte.

## [1.4.1] — 2026-12-04

### Resiliência

- **Fonte alternativa para a previsão (wttr.in)**: quando o Open-Meteo está indisponível — limite diário atingido (`429 Daily API request limit exceeded`), sobrecarga ou falha — a previsão passa automaticamente ao wttr.in com dados reais (condições atuais, 3 dias com períodos de 3 h, nascer/pôr do sol real). O mesmo para os mapas da grelha e as favoritas (um pedido por ponto, subconjunto dos pontos aceitável). A interface mantém-se intacta: cartões que dependem de dados de 15 minutos ou do histórico mostram o seu estado de «dados insuficientes» e o banner informativo explica o horizonte de 3 dias. Quando a fonte principal recupera, a app volta ao horizonte de 7 dias sozinha.
- **Disjuntor de inacessibilidade**: timeouts e anfitriões inacessíveis (DNS, ligação recusada) abrem agora uma pausa curta de 3 minutos, além da pausa de quota (15 min). Antes, um anfitrião bloqueado (ex.: api.ipma.pt sem rota) custava 10 s de espera em cada pedido; agora a 1.ª falha abre a pausa e os pedidos seguintes respondem em milissegundos com a cache persistida.
- **Aviso persistente da fonte alternativa**: enquanto a resposta servida vier do wttr.in, o banner informativo acompanha todas as respostas dentro do TTL da cache (a cache guarda só o bundle; o aviso vive junto à entrada).

### Interface

- **Horizonte dinâmico**: os títulos «Próximos 7 dias» (Início) e «Próximos 7 dias» dos cartões do Planeador passam a refletir o número real de dias disponíveis (ex.: «Próximos 3 dias» com a fonte alternativa), em vez de prometer um horizonte que os dados não têm.
- **Atribuição atualizada**: rodapé e barra lateral indicam a fonte alternativa wttr.in.

### Testes

- Novo conjunto de testes do adaptador wttr.in (13 testes): conversão de códigos WWO→WMO, relógio de 12 h, HHMM, dia/noite contra o nascer/pôr real, agregações diárias e contrato do bundle. Suite completa: 123 testes a passar.

## [1.4.0] — 2026-12-03

### Novas funcionalidades

- **Comunidade com conta Google (Firebase)**: início de sessão com Google no separador Comunidade (SDK Web do Firebase, `firebase ^13.4.0`), comentários em tempo real via Firestore com identidade do autor (nome, foto) e validade de 2 dias (48 horas) tanto no Firestore como na API local. Sem as variáveis `NEXT_PUBLIC_FIREBASE_*`, a comunidade funciona em modo local (alcunha por dispositivo, retenção de 2 dias na API), sem regressões — ver **FIREBASE_SETUP.md**.
- **Publicação resiliente**: o contexto meteorológico anexado ao comentário tornou-se opcional — o mural continua a funcionar mesmo com as fontes externas em quota (a publicação não depende da previsão ativa).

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
