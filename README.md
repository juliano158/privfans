# Plataforma de Conteúdo Exclusivo — versão para deploy externo
Versão standalone (Node + Express + SQLite) da plataforma que hoje existe como Space fullstack no Muse. Foi criada porque o Space do Muse não pode ser compartilhado por link público e o código-fonte dele não é exportável. Este projeto é o código que pode subir para uma hospedagem externa.
## O que está pronto
- Cadastro/login: nome, e-mail, senha, data de nascimento, CPF com validação dos dígitos verificadores, bloqueio de menores de 18.
- Verificação 18+ própria (sem provedor externo): documento frente/verso, selfie segurando o documento, CPF. Conferências automáticas: CPF válido, CPF igual ao do cadastro, 18+, nome do documento igual ao do cadastro, selfie e documento enviados. Se tudo bater, aprova na hora; senão vai para a fila manual da moderação (rejeitar exige motivo).
- Feed vazio no início, Explorar (Em alta / Menor preço / Mais novas), posts com blur para não assinantes, curtir, salvar, upload de foto/vídeo.
- Virar criadora, perfil editável, preço mensal/trimestral/anual, promoções relâmpago, lives agendadas (agendamento + status — sem streaming de vídeo real; isso precisa de um provedor de streaming).
- Assinatura, mimo e conteúdo pago por mensagem só por Pix real (União 7 Pay). Sem cartão, sem modo demonstração, sem criadoras de exemplo. Divisão: criadora 85% | taxa Pix 12% | plataforma 3% líquido.
- Não dá para assinar/mandar mimo/mensagem para si mesmo. Perfil próprio mostra "Gerenciar meu perfil".
- Chat/mensagens, painel da criadora com saldo, saque via Pix (chave Pix só no painel da criadora, nunca na conta de fã).
- Indique e ganhe: código no cadastro e na aba Conta, com copiar/compartilhar.
- Meu perfil e dados, notificações com sininho.
- Termos, privacidade, LGPD, denúncia e moderação.
- Na frente aparece só "Pix". Nenhum nome de gateway é exibido.
## Como subir — recomendado: Railway
Railway aceita Node + SQLite com disco persistente e variáveis de ambiente. Vercel não é recomendada: ela é serverless e o SQLite em arquivo não persiste entre execuções.
### 1. Subir o código para o GitHub
cd deploy-plataforma; git init; git add .; git commit -m "Plataforma de conteúdo exclusivo v1"; git remote add origin https://github.com/juliano158/privfans.git; git push -u origin main
### 2. Criar o projeto no Railway
1. https://railway.app → New Project → Deploy from GitHub Repo → escolha o repositório.
2. Railway detecta o Dockerfile e faz o build sozinho.
3. Em Variables, configure: JWT_SECRET (frase longa aleatória), UNIAO7PAY_API_KEY (chave da União 7 Pay rota White, 12%, nunca cole no código/GitHub, só na variável do Railway), PUBLIC_URL (URL pública do app, ex: https://privfans.up.railway.app - depois trocar pelo domínio oficial Privfans), FLASHPAG_API_KEY opcional só para saque automático, PORT o Railway define sozinho.
4. Em Volumes, crie um volume montado em /app/data e defina DB_PATH=/app/data/data.sqlite — sem isso o banco apaga a cada deploy.
5. Deploy. Teste: criar conta → verificação → criar criadora → assinar com Pix de R$ 10,00 ou mais (mínimo da União 7 Pay).
## Variáveis de ambiente
JWT_SECRET sim, para assinar sessões; UNIAO7PAY_API_KEY sim para Pix real; PUBLIC_URL sim para webhook; FLASHPAG_API_KEY não, para saque automático; DB_PATH não, padrão data.sqlite; PORT não, padrão 3000.
## Endpoints principais
POST /api/register, POST /api/login, GET /api/me, POST /api/verification, GET /api/verification/status, GET /api/home, GET /api/explore, POST /api/creators, PUT /api/creators/:id, POST /api/posts, POST /api/subscribe, POST /api/tip, POST /api/chat/:creatorId/message, POST /api/chat/message/:id/unlock, GET /api/creator/panel, POST /api/creator/withdraw, POST /api/webhooks/uniao7pay (recebe payment.confirmed e libera), GET /api/notifications, GET /api/moderation
## Segurança
Senhas com bcrypt, sessões com JWT, CPF validado, 18+ bloqueado. Documentos e selfies ficam em public/uploads/ — em produção, restrinja o acesso só para a moderação. Nunca exponha chaves de API no front-end, no Git ou no chat.
