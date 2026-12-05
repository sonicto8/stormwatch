# STORMWATCH

Meteorologia em tempo real para Portugal — previsão, avisos oficiais do IPMA, radar de precipitação animado, assistente STORM AI, comunidade em tempo real e partilha de emergência por WhatsApp. Interface **inteiramente em português europeu (pt-PT)**, instalável no iPhone como app (PWA) e com notificações push (iOS 16.4+).

**Sem subtítulos, sem marcas extra — o nome é apenas STORMWATCH.**

**Documentação:** [DEPLOY.md](DEPLOY.md) — publicar sem custos (Vercel + Turso, Cloudflare Tunnel) · [GUIA.md](GUIA.md) — guia rápido para utilizadores (uso, instalação iPhone/Android, publicação) · [FIREBASE_SETUP.md](FIREBASE_SETUP.md) — ativar a comunidade com conta Google · [CHANGELOG.md](CHANGELOG.md) — registo de alterações.

---

## Identidade visual

Paleta inspirada no céu e no clima, com **cantos retos (0 px)** em toda a interface — estética técnica, profissional e de leitura imediata:

| Papel | Cor | Hex |
| --- | --- | --- |
| Primária (Azul Céu) | `#3498DB` |
| Secundária (Azul Escuro) | `#1E3A5F` |
| Fundo (Branco Gelo) | `#F5F9FC` |
| Destaque (Amarelo Sol) | `#F4C542` |
| Aviso moderado (Laranja) | `#FF8C42` |
| Alerta crítico (Vermelho) | `#E63946` |
| Texto (Cinzento Escuro) | `#2D3436` |

Gradiente de assinatura: `linear-gradient(135deg, #3498DB → #1E3A5F)`. Os mesmos tokens alimentam botões, cartões, menus, gráficos (Recharts) e ícones meteorológicos animados. Tema escuro derivado da mesma identidade (navy profundo + azul céu claro).

Regras de superfície:

- **Modo claro/escuro** com 3 opções nas Definições (Claro · Escuro · Automático) e alternação rápida no botão lua/sol da barra superior. A escolha persiste no dispositivo e a cor da barra do sistema acompanha o tema ativo.
- **Contornos reservados à navegação** — cartões, botões e painéis de conteúdo não têm contorno (fundo + sombra); o contorno visível (`.nav-outline`) fica apenas no menu lateral/barra de abas e nos separadores ativos. Severidade mantém barra lateral esquerda (border-l) nos avisos IPMA.

---

## Resiliência e dados em cache

As fontes externas gratuitas (Open-Meteo, IPMA, RainViewer) podem esgotar a quota diária ou falhar brevemente. Nesses casos a aplicação **degrada com elegância** — nunca mostra um ecrã vazio:

- **Fonte alternativa (wttr.in)** — se o Open-Meteo estiver indisponível (limite diário, sobrecarga ou falha), a previsão, os mapas da grelha e as favoritas passam automaticamente ao wttr.in (dados reais, horizonte de 3 dias, sem passo de 15 minutos), com um banner informativo. Quando a fonte principal recupera, a app volta ao horizonte completo de 7 dias sozinha.
- **Cache em três camadas** — memória no servidor (10 min) + base de dados persistente no servidor (WeatherCache) + snapshot no dispositivo (IndexedDB, 24 h).
- **Disjuntor de quota** — quando uma fonte devolve 429, as chamadas seguintes falham instantaneamente durante uma pausa curta, em vez de martelar a fonte e tornar cada pedido lento.
- **Disjuntor de inacessibilidade** — timeouts e anfitriões inacessíveis (DNS, ligação recusada) abrem uma pausa curta de 3 minutos: os pedidos seguintes falham de imediato e servem cache, sem esperar 10 s por um anfitrião que não responde.
- **Stale-while-revalidate** — ao responder com cache, o servidor refresca em segundo plano: o pedido seguinte já traz dados novos.
- **Falhas de rede sem re-tentativa** — anfitrião inacessível (DNS, ligação recusada) não é re-tentado dentro do mesmo pedido: a resposta vai logo para a cache, sem duplicar a espera.
- **Aviso discreto e temporário** — um banner âmbar informa «dados em cache há X min», fecha com o botão X, esconde-se sozinho ao fim de 20 s e desaparece quando os dados voltam a ser atualizados. Cache com menos de 2 h não mostra aviso.
- **Recuperação adaptativa** — enquanto existir aviso, o cliente tenta atualizar em ciclos curtos de 2 min; recuperada a fonte, volta ao ciclo normal de 10 min.

## Funcionalidades principais

- **Início** — hero com temperatura, tendência das últimas 3 horas, comparação «hoje vs ontem», resumo inteligente, contagem decrescente de chuva com barras hora a hora, bússola de vento, grelha de detalhes (máxima/mínima, humidade, UV, pressão, visibilidade, qualidade do ar), Sol & Lua com arco solar e fase da lua, linha horária 48 h, gráfico, 7 dias com faixas térmicas, histórico, recomendações e índices de atividades.
- **Barra de favoritos** — selos com meteocon e temperatura atual de cada localidade favorita; um toque troca a localização (pedido em lote único, cache de 10 min).
- **Alertas** — alertas inteligentes STORMWATCH + avisos oficiais do IPMA (cores oficiais) para todo o país, feed em tempo real (SSE) e atalho para notificações push.
- **Radar** — radar de precipitação animado (RainViewer) com mapas de temperatura, vento e nuvens; reportes da comunidade no mapa.
- **Comunidade** — mural com conta Google (Gmail) e tempo real nativo: iniciando sessão com o Google, os comentários ficam assinados com nome e foto, guardados no Firestore e **apagados automaticamente após 2 dias (48 h)**; sem Firebase, funciona em modo local (alcunha por dispositivo + socket.io). Configuração em **[FIREBASE_SETUP.md](FIREBASE_SETUP.md)**.
- **Planeador** — melhor dia para lavar o carro, estender roupa, atividades ao ar livre e piquenique + panorama dedicado do fim de semana com nota de qualidade 0–100.
- **STORM AI** — assistente que responde sobre o tempo atual e os próximos dias com base nos dados reais.
- **Definições** — perfil (sensibilidade ao frio/calor, atividades), favoritas, contactos de emergência (2) com partilha WhatsApp, notificações push, unidades e tema.

## Requisitos

- **Bun** 1.1+ (runtime e gestor de pacotes)
- Portas livres: **3000** (app Next.js), **3003** (alerts-service), **3010** (comment-service, socket.io) e **3004** (interno, apenas localhost)

## Executar localmente (3 terminais)

### Terminal 1 — dependências e base de dados (Prisma)

```bash
bun install
bun run db:push
```

O esquema Prisma (utilizadores do dispositivo, contactos de emergência, localidades favoritas, comentários da comunidade) é aplicado à base SQLite em `db/`.

### Terminal 2 — aplicação Next.js (porta 3000)

```bash
bun run dev
```

```
▲ Next.js 16.1.x (Turbopack)
- Local: http://localhost:3000
✓ Ready
```

### Terminal 3 — serviço de alertas (porta 3003)

```bash
cd mini-services/alerts-service
bun run dev
```

```
[STORMWATCH alerts-service] listening on port 3003
```

Sonda o IPMA a cada **5 minutos**, deteta avisos novos (diff), mantém um stream **SSE** para a app e envia **Web Push (VAPID)** aos dispositivos subscritos. As chaves VAPID são geradas localmente — ver `mini-services/alerts-service/README.md`.

> O **comment-service** (socket.io na porta **3010**, difusão instantânea dos comentários) arranca da mesma forma, em `mini-services/comment-service`. Sem ele, a comunidade continua a funcionar por atualização periódica.

### Variáveis de ambiente (opcionais)

| Variável | Efeito |
| --- | --- |
| `DATABASE_URL` | Caminho da base de dados Prisma (predefinição: `file:../db/stormwatch.db`). |
| `OPEN_METEO_API_KEY` | **Chave de API do Open-Meteo** (grátis em open-meteo.com → conta → API key). Recomendado em servidores com IP partilhado: sem chave, todos os utilizadores desse IP partilham a mesma quota diária e, quando ela se esgota, a app mostra os últimos dados em cache com um aviso até à reposição (meia-noite UTC). Com chave, a quota passa a ser própria e independente. A app funciona sem ela — a chave só evita o limite. |
| `NEXT_PUBLIC_FIREBASE_*` | **Comunidade com conta Google** — 6 variáveis do SDK Web do Firebase (ver `.env.example` e **FIREBASE_SETUP.md**). Sem elas, a comunidade funciona em modo local (alcunha por dispositivo). |
| Chaves VAPID (alerts-service) | Ver `mini-services/alerts-service/README.md`; sem elas, o push fica «Não configurado» nas Definições. |

### O estado «em cache» quando a fonte atinge o limite

Quando a fonte externa (Open-Meteo) devolve `429 Daily API request limit exceeded`, a aplicação **não falha**: passa à **fonte alternativa wttr.in** (3 dias, com banner informativo) e, se esta também falhar, serve os últimos dados válidos (memória + base de dados) e recupera sozinha. Comportamento:

- **Cache com menos de 2 horas** — degradação silenciosa: nenhum aviso é mostrado (os dados são praticamente atuais); apenas o rodapé de fontes continua a indicar a origem.
- **Cache mais antiga** — aviso informativo com a idade dos dados (ex.: «Previsão em cache (há 3 h) — limite gratuito de utilização da fonte atingido; a atualização retoma automaticamente.»).
- **Recuperação automática** — cada pedido faz uma revalidação em segundo plano (stale-while-revalidate) e as falhas transitórias têm uma re-tentativa interna; o cliente também volta a pedir a cada 10 minutos.
- **GPS estável** — as chaves de cache são arredondadas a ~1 km, para o GPS do telemóvel (que varia a cada leitura) reutilizar a mesma entrada em vez de criar novos pedidos.

Se o limite aparecer com frequência no teu servidor, define `OPEN_METEO_API_KEY`.

## Ver no iPhone (HTTPS obrigatório)

O GPS e o Web Push exigem HTTPS. No local, expõe a app com um túnel:

```bash
# Túnel rápido (URL temporário)
cloudflared tunnel --url http://localhost:3000

# Domínio fixo (requer túnel já criado no Cloudflare)
cloudflared tunnel run stormwatch
```

Alternativas: `npx localtunnel --port 3000` ou `ngrok http 3000`.

No iPhone (Safari — o iOS só permite instalação PWA pelo Safari):

1. Abre o URL **https** do túnel.
2. Ecrã de boas-vindas → **«Ativar localização»** (se recusares a permissão, usa **«Pesquisar cidade»**).
3. Partilhar → **Adicionar ao Ecrã Inicial** → abre pelo ícone STORMWATCH.
4. Em **Definições → Notificações push → Ativar notificações** (três condições do iOS 16.4+: app instalada no ecrã principal, autorização explícita e app/serviço ativos em segundo plano).

## Deploy

> Guia detalhado de publicação gratuita (Vercel + Turso, Cloudflare Tunnel, checklist pós-publicação): **[DEPLOY.md](DEPLOY.md)**.

### Vercel

```bash
bunx vercel            # deteta Next.js automaticamente
bunx vercel --prod
```

- Base de dados: usa um SQLite persistente num volume (Railway/Fly) ou troca o provider Prisma por Postgres/Turso.
- O alerts-service não corre na Vercel — hospeda-o num serviço separado (Railway/Fly) e define o host público nos clientes (`alerts-service-client.ts`).
- **Comunidade em produção:** cria um projeto gratuito no Firebase e define as 6 variáveis `NEXT_PUBLIC_FIREBASE_*` no Vercel — passo a passo em **[FIREBASE_SETUP.md](FIREBASE_SETUP.md)**.

### Railway

```bash
bunx @railway/cli init
bunx @railway/cli up
```

Define `start` como `bun run start` (ou usa o Dockerfile gerado) e adiciona um volume para `db/`. Railway suporta múltiplos serviços no mesmo projeto — cria um segundo serviço para `mini-services/alerts-service`.

### Fly.io

```bash
fly launch                # gera fly.toml (Next.js)
fly deploy
fly volumes create stormwatch_data --size 1 --mount-path /app/db
```

Corre o alerts-service como processo adicional (`[processes]` no `fly.toml`) ou como app separada na mesma rede interna.

## Arquitetura

```
Next.js 16 (App Router, Turbopack) ── porta 3000
  ├─ Route handlers /api/* ─ cache 10 min + Zod (respostas upstream validadas)
  ├─ Prisma (SQLite) ─ perfil, contactos de emergência, favoritas, comentários (modo local)
  ├─ Firebase (opcional) ─ Auth Google + Firestore: mural da comunidade em produção
  └─ Cliente socket.io → gateway → porta 3010 (difusão ao vivo, modo local)

mini-services/alerts-service ── porta 3003
  └─ Poll IPMA (5 min) · diff de avisos · SSE /api/stream · Web Push VAPID

mini-services/comment-service ── porta 3010 (socket.io) · 3004 (interno, localhost)
  └─ Difusão `comment:new` a todos os clientes ligados
```

**Fontes de dados (apenas estas):** Open-Meteo (forecast, air-quality, geocoding), IPMA (avisos oficiais + distritos), RainViewer (radar) e wttr.in (fonte alternativa da previsão, usada só quando o Open-Meteo está indisponível). Nenhuma chamada externa direta do browser — tudo passa por route handlers com cache de 10 minutos e validação Zod.

## Testes

```bash
bunx vitest run          # testes unitários (motores, adaptadores, schemas)
```

## Estrutura

```
src/app/api/*            route handlers (forecast, air-quality, geocoding, ipma,
                         radar, comments, reports, storm-ai, push…)
src/components/*         UI por separador (Início, Alertas, Assistente, Radar,
                         Comunidade, Planeador, Definições)
src/lib/firebase/*       cliente Firebase (Auth Google + Firestore da comunidade)
src/lib/engines/*        regras determinísticas (alertas, índices, sugestões,
                         contagem de chuva, intenções do assistente, emergência)
mini-services/*          alerts-service (3003) e comment-service (3010/3004)
prisma/schema.prisma     modelo de dados (`bun run db:push`)
public/                  manifest PWA (ícone raio STORMWATCH) + service worker
```
