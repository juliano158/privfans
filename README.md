# Plataforma de Conteúdo Exclusivo — versão para deploy externo

Versão standalone (Node + Express + SQLite) da plataforma que hoje existe como
Space fullstack no Muse. Foi criada porque o Space do Muse **não pode ser
compartilhado por link público** e o código-fonte dele não é exportável.
Este projeto é o código que pode subir para uma hospedagem externa.

## O que está pronto

- Cadastro/login: nome, e-mail, senha, data de nascimento, CPF com validação
  dos dígitos verificadores, bloqueio de menores de 18.
- Verificação 18+ própria (sem provedor externo): documento frente/verso,
  selfie segurando o documento, CPF. Conferências automáticas: CPF válido,
  CPF igual ao do cadastro, 18+, nome do documento igual ao do cadastro,
  selfie e documento enviados. Se tudo bater, aprova na hora; senão vai para
  a fila manual da moderação (rejeitar exige motivo).
- Feed vazio no início, Explorar (Em alta / Menor preço / Mais novas),
  posts com blur para não assinantes, curtir, salvar, upload de foto/vídeo.
- Virar criadora, perfil editável, preço mensal/trimestral/anual, promoções
  relâmpago, lives agendadas (agendamento + status — **sem streaming de
  vídeo real**; isso precisa de um provedor de streaming, ver abaixo).
- Assinatura, mimo e conteúdo pago por mensagem **só por Pix real**
  (União 7 Pay). Sem cartão, sem modo demonstração, sem criadoras de exemplo.
  Divisão: **criadora 85% | taxa Pix 12% | plataforma 3% líquido**.
- Não dá para assinar/mandar mimo/mensagem para si mesmo. Perfil próprio
  mostra "Gerenciar meu perfil".
- Chat/mensagens, painel da criadora com saldo, saque via Pix (chave Pix só
  no painel da criadora, nunca na conta de fã).
- Indique e ganhe: código no cadastro e na aba Conta, com copiar/compartilhar.
- Meu perfil e dados, notificações com sininho.
- Termos, privacidade, LGPD, denúncia e moderação.
- Na frente aparece só "Pix". Nenhum nome de gateway é exibido.

## Como subir — recomendado: Railway

Railway aceita Node + SQLite com disco persistente e variáveis de ambiente.
Vercel **não é recomendada** para este projeto como está: ela é serverless
e o SQLite em arquivo não persiste entre execuções. Se for usar Vercel,
troque o banco por Postgres (ex.: Neon/Supabase) antes.

### 1. Subir o código para o GitHub
```bash
cd deploy-plataforma
git init
git add .
git commit -m "Plataforma de conteúdo exclusivo v1"
git remote add origin https://github.com/SEU-USUARIO/plataforma-conteudo.git
git push -u origin main
```

### 2. Criar o projeto no Railway
1. https://railway.app → New Project → Deploy from GitHub Repo → escolha o repositório.
2. Railway detecta o `Dockerfile` e faz o build sozinho.
3. Em **Variables**, configure (ver `.env.example`):
   - `JWT_SECRET` — uma frase longa e aleatória (obrigatório em produção)
   - `UNIAO7PAY_API_KEY` — chave da União 7 Pay (rota White, 12%). **Nunca**
     cole a chave no código, no chat ou no GitHub — só na variável do Railway.
   - `PUBLIC_URL` — a URL pública do app no Railway (ex.:
     `https://plataforma-conteudo.up.railway.app`). Serve para o webhook do Pix.
   - `ADMIN_EMAIL` — e-mail do admin (moderação e baixa de saques).
     Sem ele, ninguém consegue ver a moderação nem dar baixa em saque.
   - `FLASHPAG_API_KEY` — não é mais usada. O saque é manual e honesto:
     o pedido nasce como "pendente" e o Pix é enviado manualmente pela
     plataforma; o admin marca como concluído ou falhou
     (`POST /api/creator/withdraw/:id/status`). Um saque marcado como
     falhou volta ao saldo da criadora automaticamente.
   - `PORT` — o Railway define sozinho.
4. Em **Volumes**, crie um volume montado em `/app/data` e defina
   `DB_PATH=/app/data/data.sqlite` — sem isso o banco apaga a cada deploy.
   Os uploads ficam em `public/uploads/`; em produção prefira um storage
   (S3/R2) — hoje ficam no disco do servidor.
5. Deploy. Abra a URL e teste: criar conta → verificação → criar criadora
   → assinar com Pix de R$ 10,00 ou mais (mínimo da União 7 Pay).

### Alternativa: VPS (qualquer servidor Linux com Node 20+)
```bash
npm install
cp .env.example .env   # preencha as chaves
npm start              # porta 3000 por padrão
```
Use um proxy reverso (nginx/Caddy) com HTTPS e um domínio próprio.

## Variáveis de ambiente

| Variável | Obrigatória | Para quê |
|---|---|---|
| `JWT_SECRET` | sim | Assinar as sessões (login) |
| `UNIAO7PAY_API_KEY` | sim, para Pix real | Criar cobrança Pix |
| `PUBLIC_URL` | sim, para webhook | Receber `payment.confirmed` e liberar o conteúdo |
| `ADMIN_EMAIL` | sim, para moderação | E-mail do admin (ver pedidos 18+ e dar baixa em saques) |
| `FLASHPAG_API_KEY` | não (não usada) | Removida do saque — o saque é manual, com status pendente |
| `DB_PATH` | não | Caminho do SQLite (padrão `data.sqlite`) |
| `PORT` | não | Porta (padrão 3000) |

Exemplo completo em `.env.example`. **Nunca** suba um `.env` real para o Git.

## Endpoints principais

- `POST /api/register` · `POST /api/login` · `GET /api/me`
- `POST /api/verification` · `GET /api/verification/status`
- `GET /api/home` · `GET /api/explore` · `POST /api/creators` · `PUT /api/creators/:id`
- `POST /api/posts` · `POST /api/subscribe` · `POST /api/tip`
- `POST /api/chat/:creatorId/message` · `POST /api/chat/message/:id/unlock`
- `GET /api/creator/panel` · `POST /api/creator/withdraw`
- `POST /api/webhooks/uniao7pay` — recebe `payment.confirmed` e libera o efeito
- `GET /api/notifications` · `GET /api/moderation`

## O que ainda falta para subir de fato

- [ ] Conta no Railway (ou VPS) e repositório no GitHub com este código.
- [ ] `JWT_SECRET` novo e `UNIAO7PAY_API_KEY` (rota White) nas variáveis do host.
- [ ] `PUBLIC_URL` com a URL pública, para o webhook do Pix funcionar.
- [ ] Volume persistente para o SQLite (ou migrar para Postgres).
- [ ] Domínio próprio + HTTPS (o Railway já dá HTTPS no domínio dele).
- [ ] Testar um Pix real de R$ 10,00+ no ambiente de produção e confirmar
      que o webhook libera a assinatura.
- [ ] (Futuro) Streaming de vídeo real para lives — hoje é só agendamento +
      status. Precisa de provedor (Mux, Cloudflare Stream, LiveKit etc.)
      com conta e custo por minuto/espectador.
- [ ] (Futuro) Gateway de Pix mais barato para dar 90% à criadora sem
      prejuízo — com a União a 12%, 85% é o teto que ainda lucra 3%.
      Alternativas com CPF: Asaas (R$ 1,99 por Pix). AbacatePay e Mercado
      Pago pedem CNPJ e a AbacatePay não aceita conteúdo adulto nos termos.

## Segurança

- Senhas com bcrypt, sessões com JWT, CPF validado, 18+ bloqueado.
- Documentos e selfies de verificação ficam numa pasta privada fora de
  `public/` (junto ao banco, no volume persistente) e só abrem pela rota
  autenticada `/api/verification/file/:id/:field`, para a dona do documento
  ou o admin (`ADMIN_EMAIL`). A moderação (`/api/moderation`) só abre para
  o admin. Nunca suba documentos reais sem essa proteção.
- Saque manual e honesto: o pedido nasce "pendente" e o Pix é enviado
  manualmente; o admin marca concluído ou falhou, e um saque falhou volta
  ao saldo da criadora. Nenhum saque aparece como "enviado" sem Pix real.
- Nunca exponha chaves de API no front-end, no Git ou no chat.

---
