# Ativar a Comunidade (comentários + conta Google) com Firebase

Este guia ativa, em **cerca de 5 minutos**, o mural da comunidade em produção
(comentários guardados no Firestore, início de sessão com a conta Google/Gmail
e limpeza automática aos 2 dias).

## O que muda com o Firebase ativo

| Sem Firebase (atual) | Com Firebase |
| --- | --- |
| Comentários só no servidor local (não persistem no Vercel) | Comentários guardados no Firestore, visíveis a todos |
| Alcunha anónima por dispositivo | Conta Google: nome + foto + e-mail |
| Tempo real por socket.io (não existe no Vercel) | Tempo real nativo (`onSnapshot`) |
| Limpeza aos 2 dias pelo servidor | Validade de 2 dias por comentário + limpeza automática |

## Passo 1 — Criar o projeto (gratuito)

1. Abre <https://console.firebase.google.com> e clica **Add project** (ou «Criar projeto»).
2. Nome: `stormwatch` (ou o que preferires). Google Analytics: pode ficar **desativado**.
3. Quando terminar, abre o projeto.

## Passo 2 — Registar a app Web e copiar a configuração

1. No painel inicial do projeto, clica no ícone **Web** (`</>`) — «Add app».
2. Apelido: `STORMWATCH Web`. Não marques «Firebase Hosting».
3. O console mostra um bloco `const firebaseConfig = { ... }`. Copia os **seis valores**:

```js
const firebaseConfig = {
  apiKey: "AIza…",
  authDomain: "stormwatch-xxxx.firebaseapp.com",
  projectId: "stormwatch-xxxx",
  storageBucket: "stormwatch-xxxx.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456",
};
```

4. Vai ao repositório no GitHub → **Settings → Secrets and variables → Actions**
   não é usado aqui. No **Vercel**: projeto STORMWATCH → **Settings →
   Environment Variables** e cria estas 6 variáveis (em todos os ambientes):

```
NEXT_PUBLIC_FIREBASE_API_KEY=<apiKey>
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=<authDomain>
NEXT_PUBLIC_FIREBASE_PROJECT_ID=<projectId>
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=<storageBucket>
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=<messagingSenderId>
NEXT_PUBLIC_FIREBASE_APP_ID=<appId>
```

(Para desenvolvimento local, copia `.env.example` para `.env.local` e preenche
os mesmos valores.)

## Passo 3 — Criar a base Firestore

1. Menu lateral → **Build → Firestore Database** → **Create database**.
2. Localização: `europe-west1` (Bélgica) ou `europe-southwest1` (Madrid) —
   qualquer região europeia serve. Modo: **Production**.
3. Na coleção, **não precisas de criar nada manualmente**: a app cria a
   coleção `comments` no primeiro comentário.

## Passo 4 — Ativar o início de sessão com o Google

1. Menu lateral → **Build → Authentication** → **Get started**.
2. Separador **Sign-in method** → **Google** → ativa → define um nome de
   suporte do projeto → **Save**.
3. Separador **Settings → Authorized domains**:
   - `localhost` já vem incluído (desenvolvimento).
   - Clica **Add domain** e adiciona o teu domínio do Vercel, por exemplo
     `stormwatch.vercel.app` (e o domínio personalizado, se houver).

## Passo 5 — Regras de segurança do Firestore

**Firestore Database → Rules** → substitui tudo por isto → **Publish**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /comments/{id} {
      // Leitura pública; escrita apenas autenticada, validada pelo servidor.
      allow read: if true;

      allow create: if request.auth != null
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.message is string
        && request.resource.data.message.size() > 0
        && request.resource.data.message.size() <= 280
        && request.resource.data.createdAt == request.time
        && request.resource.data.expiresAt == request.time + duration.value(48, 'h');

      // Eliminar só é permitido a quem tem sessão iniciada…
      allow update: if false;

      // …e para documentos, apenas os já expirados (limpeza dos 2 dias).
      allow delete: if request.auth != null
        && resource.data.expiresAt < request.time;
    }
  }
}
```

Estas regras garantem: mensagem ≤ 280 caracteres, validade exata de 2 dias,
inguém altera ou apaga comentários de outros (a limpeza só afeta expirados).

## Passo 6 — Publicar e verificar

1. Faz push para o GitHub (o Vercel reconstrói automaticamente) ou, no Vercel,
   **Deployments → Redeploy** depois de criar as variáveis.
2. Abre a app publicada → separador **Comunidade** → **Entrar com o Google**.
3. Publica um comentário: aparece ao vivo para todos; em 48 h desaparece.

## Resolução de problemas

| Sintoma | Causa provável | Correção |
| --- | --- | --- |
| «auth/unauthorized-domain» | Domínio do Vercel não autorizado | Passo 4.3 — adicionar domínio |
| «Missing or insufficient permissions» | Regras não publicadas ou incorretas | Passo 5 — publicar as regras |
| Mural sem conta Google (comentário anónimo por dispositivo) | Variáveis `NEXT_PUBLIC_FIREBASE_*` ausentes na build do Vercel | Passo 2.4 + redeploy |
| Comentários não aparecem ao vivo | Firestore na região errada ou regras sem `read` | Confirmar Passos 3 e 5 |

O servidor continua a funcionar **sem** Firebase (desenvolvimento e recurso):
neste caso a app usa a API interna, como antes.
