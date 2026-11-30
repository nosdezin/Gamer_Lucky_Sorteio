# Gamer Lucky

Aplicação Next.js de sorteios de chaves Steam e Epic Games, com Prisma, SQLite no desenvolvimento e PostgreSQL/Supabase em produção.

## Desenvolvimento

1. Instale Node.js 20+ e execute `npm install`.
2. Copie `.env.example` para `.env` e configure um `AUTH_SECRET` aleatório com pelo menos 32 caracteres.
3. Com SQLite: `DATABASE_URL="file:./dev.db" npm run db:push`.
4. Configure opcionalmente `ADMIN_EMAIL` e `ADMIN_PASSWORD`, depois execute `npm run db:seed`.
5. Execute `npm run dev`.

O cadastro público cria somente usuários. Administradores são criados/promovidos pelo seed, no servidor. Senhas de 12–128 caracteres usam scrypt. Após cadastrar, o usuário recebe um aviso de onboarding e deve preencher o Instagram ou a conta do X antes de participar de sorteios.

## Recuperação de senha por e-mail

Selecione o provedor explicitamente com `EMAIL_PROVIDER` (`mailtrap` ou `resend`), configure `EMAIL_FROM`, `APP_URL` e `PASSWORD_RESET_SECRET` (segredo aleatório independente com pelo menos 32 caracteres; se omitido, usa `AUTH_SECRET`). Em produção, use `APP_URL` HTTPS. A API retorna indisponibilidade se o provedor selecionado estiver sem configuração; não usa outro provedor silenciosamente.

### Testar com Mailtrap Email Sandbox

1. Crie/abra uma conta Mailtrap e acesse **Email Testing → Sandboxes** (em algumas contas, **Sandboxes** no menu lateral). Abra o Sandbox de desenvolvimento, como **My Sandbox**.
2. Na aba **Integration**, selecione **SMTP** e copie o Host, Port, Username e Password exibidos para aquele Sandbox. As credenciais são específicas da caixa; não use tokens de Email Sending. Consulte o [guia oficial de SMTP do Sandbox](https://docs.mailtrap.io/email-sandbox/setup/sandbox-smtp-integration.md).
3. No `.env` local, configure:

   ```dotenv
   EMAIL_PROVIDER="mailtrap"
   EMAIL_FROM="Gamer Lucky <noreply@example.com>"
   APP_URL="http://localhost:3000"
   MAILTRAP_SMTP_HOST="sandbox.smtp.mailtrap.io"
   MAILTRAP_SMTP_PORT="2525"
   MAILTRAP_SMTP_USER="valor Username do Sandbox"
   MAILTRAP_SMTP_PASS="valor Password do Sandbox"
   ```

   Substitua host e porta pelos valores exibidos na tela **Integration** se forem diferentes. O envio usa TLS obrigatório via STARTTLS em portas que não sejam 465; na porta 465 usa TLS direto. Não comite o `.env` nem compartilhe as credenciais.
4. Execute `npm run dev`, solicite a recuperação de senha com **Esqueci minha senha** e confira a mensagem na caixa do Sandbox no painel Mailtrap. O Sandbox captura os e-mails para inspeção e **não os entrega ao endereço real do destinatário**; esse ambiente serve apenas para testar layout e fluxo.

Para produção, selecione `EMAIL_PROVIDER="resend"`, configure `RESEND_API_KEY` e use um remetente verificado em `EMAIL_FROM`. Não deixe credenciais SMTP do Sandbox configuradas como solução de envio de produção.

O fluxo gera código aleatório de seis dígitos, persiste somente HMAC do código, expira em 10 minutos, invalida códigos anteriores e só aceita cinco tentativas. O servidor limita solicitações por endereço (3/hora) e IP (10/15 min), retorna a mesma resposta genérica para e-mails existentes e inexistentes, e consome o código uma única vez dentro da transação que atualiza a senha. O e-mail HTML tem identidade Gamer Lucky; códigos, senhas e credenciais SMTP não são gravados em logs.

Após persistir um novo sorteio, o servidor agenda o anúncio fora da resposta da criação. Ele envia mensagens individuais (sem expor outros destinatários), paginadas em lotes de 100 e com até cinco envios simultâneos; cada mensagem inclui jogo, plataforma, título, preço por número e link do sorteio. Falhas de email não desfazem nem bloqueiam a criação e são registradas somente com ID do sorteio, provedor e contagem de falhas. Sem configuração do provedor, o envio é explicitamente ignorado e registrado. Esse envio usa `after()` da aplicação e não uma fila persistente; falhas não têm retry automático. Cada sorteio persistido agenda um anúncio; uma fila durável/idempotência de email não faz parte da implementação atual.

## Persistência e uploads

SQLite é o banco de desenvolvimento e mantém as imagens em `ImageAsset.data`, para que uploads locais continuem disponíveis após reiniciar. Com PostgreSQL/Supabase, os arquivos ficam no Supabase Storage; o Postgres guarda somente o caminho (`storagePath`) e o tipo MIME em `ImageAsset`. A aplicação usa a API REST do Storage apenas no servidor e não exige o SDK do Supabase.

PNG, JPG e WebP são validados pelo conteúdo real, pelo MIME e pelo tamanho. Avatares têm limite de 2 MB; imagens de sorteio têm limite de 5 MB. Nomes de objetos são gerados pelo servidor; o nome enviado pelo usuário não é usado. Avatares ficam em bucket privado e as imagens de sorteio em bucket público para poderem ser exibidas sem autenticação.

Recomendação para fotos de sorteio: 2000 × 900 px, proporção 20:9, WebP ou JPEG, assunto centralizado.

## Configuração Supabase

1. Crie um projeto e escolha uma senha forte para o banco. Em **Project Settings → Database → Connect**, copie a URL **Transaction pooler** (porta `6543`) para `DATABASE_URL` e acrescente `?pgbouncer=true` se ainda não houver parâmetros. Essa é a conexão usada pela aplicação serverless. Para `DIRECT_URL`, prefira a URL **Direct connection** (porta `5432`); se a Vercel não alcançar o host direto por restrições de rede/IPv6, use a URL **Session pooler** (porta `5432`) apenas para executar migrations manualmente, uma de cada vez. Faça URL-encode dos caracteres especiais da senha.
2. Em **Project Settings → API**, copie a **Project URL** para `SUPABASE_URL` e a chave **service_role** para `SUPABASE_SERVICE_ROLE_KEY`. A service-role key ignora políticas RLS; mantenha-a exclusivamente no servidor, nunca use `NEXT_PUBLIC_` e nunca a compartilhe ou comite. `SUPABASE_ANON_KEY` não é necessária pelo fluxo atual.
3. Configure buckets em **Storage → New bucket**:

   | Nome exato | Acesso | Limite | MIME permitidos |
   |---|---|---:|---|
   | `gamer-lucky-avatars` | privado | 2 MB | `image/jpeg`, `image/png`, `image/webp` |
   | `gamer-lucky-raffle-images` | público | 5 MB | `image/jpeg`, `image/png`, `image/webp` |

   Não crie políticas de escrita para `anon`/`authenticated`. O backend acessa ambos os buckets com a service-role key. O bucket público permite leitura pública das imagens de sorteio; o bucket de avatares não deve ser marcado como público. A rota da aplicação autentica o dono do avatar antes de lê-lo.
4. As migrations ficam versionadas em `prisma/migrations`. Em um banco novo, configure `DATABASE_URL` e `DIRECT_URL` no ambiente local/CI e execute **uma vez, antes de usar a aplicação**: `npm run db:supabase:migrate`. O comando usa `DIRECT_URL` e aplica migrations pendentes; não execute em paralelo com outro deploy/migration. `npm run db:supabase:generate` apenas gera o cliente e não acessa o banco.

   Se o banco já foi criado anteriormente com `prisma db push`, não rode `migrate deploy` às cegas: primeiro faça backup e confira `_prisma_migrations` e se o schema existente corresponde exatamente ao estado final das migrations. Só se o schema final já estiver completo e validado, faça baseline em cada migration sem modificar tabelas:

   ```sh
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261128000000_gamer_lucky
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261129000000_account_recovery_and_payment_groups
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261130000000_payment_owner
   ```

   Não use esses comandos para contornar divergências. Se o schema não corresponder, reconcilie-o com backup e revisão das migrations antes de continuar.
5. Configure `AUTH_SECRET` (32+ caracteres aleatórios) e as variáveis do Mercado Pago descritas abaixo no ambiente do servidor. Não envie nenhuma chave privada pelo chat.

**RLS:** sim, RLS deve estar habilitado nas tabelas do banco. A migration SQL já executa `ENABLE ROW LEVEL SECURITY` para `User`, `Raffle`, `Entry`, `Payment` e `ImageAsset`, e cria políticas que negam operações aos papéis `anon` e `authenticated`. Não é necessário habilitar manualmente novamente no painel. O Prisma acessa o Postgres pelo servidor com a conexão de banco configurada; não use a chave `anon` para operações do app. Não ative `FORCE ROW LEVEL SECURITY` no usuário proprietário do banco, pois as rotas do servidor precisam operar nas tabelas.

**RLS do Storage:** o Supabase mantém RLS em `storage.objects`. Não adicione políticas públicas de escrita nem políticas para os papéis `anon`/`authenticated`. O app envia, lê e remove objetos somente por rotas server-side com a service-role key. A opção de bucket público libera somente leitura pública do bucket de imagens de sorteio; avatares permanecem privados. Não há transação distribuída entre Storage e Postgres: o app remove o novo objeto se a transação do banco falhar e registra falhas de limpeza de objetos antigos, que podem exigir remoção manual no painel.

| Tabela | Colunas |
|---|---|
| `User` | `id TEXT PK`, `name TEXT`, `email TEXT UNIQUE`, `passwordHash TEXT`, `role TEXT (USER/ADMIN)`, `instagramHandle TEXT NULL`, `xHandle TEXT NULL`, `profileCompleted BOOLEAN default false`, `avatarUrl TEXT NULL`, `avatarImageId TEXT UNIQUE NULL`, `createdAt TIMESTAMPTZ` |
| `Raffle` | `id TEXT PK`, `title TEXT`, `description TEXT`, `prize TEXT`, `platform TEXT default STEAM`, `imageUrl TEXT NULL`, `imageAssetId TEXT UNIQUE NULL`, `priceCents INTEGER`, `entryLimit INTEGER`, `status TEXT (OPEN/DRAWN)`, `winnerNumber INTEGER NULL`, `winnerUserId TEXT NULL`, `createdAt TIMESTAMPTZ`, `drawnAt TIMESTAMPTZ NULL` |
| `Entry` | `id TEXT PK`, `raffleId TEXT FK Raffle`, `userId TEXT FK User`, `paymentId TEXT NULL FK Payment` (lote novo), `number INTEGER`, `status TEXT (PENDING/PAID)`, `createdAt TIMESTAMPTZ`, UNIQUE `(raffleId,number)` |
| `Payment` | `id TEXT PK`, `userId TEXT NULL FK User` (dono, preservado mesmo quando entrada é liberada), `entryId TEXT NULL UNIQUE FK Entry` (compatibilidade de cobranças antigas), `amountCents INTEGER` (total do lote), `status TEXT (PENDING/PAID/FAILED)`, `providerId TEXT NULL`, `pixPayload TEXT NULL`, `qrCodeDataUrl TEXT NULL`, `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` |
| `PasswordResetChallenge` | `id TEXT PK`, `email TEXT`, `codeHash TEXT`, `requestIpHash TEXT`, `attemptCount INTEGER DEFAULT 0`, `expiresAt TIMESTAMPTZ`, `consumedAt TIMESTAMPTZ NULL`, `createdAt TIMESTAMPTZ` |
| `ImageAsset` | `id TEXT PK`, `storagePath TEXT NOT NULL`, `mimeType TEXT NOT NULL`, `createdAt TIMESTAMPTZ` |

Índices: `Entry(userId,status)`, `Entry(raffleId,status)`, `Entry(paymentId)`, `Payment(userId)`, `PasswordResetChallenge(email,createdAt)`, `PasswordResetChallenge(requestIpHash,createdAt)`, `User(email)`, UNIQUE `(raffleId,number)`. `User.avatarImageId` e `Raffle.imageAssetId` referenciam `ImageAsset`.

Uma cobrança nova contém várias participações pelo `Entry.paymentId`; a cobrança PIX única é pelo total e o webhook confirma o lote inteiro. `Payment.entryId` legado é mantido para pagamentos já existentes.

## Mercado Pago — Checkout Transparente (Orders API)

A integração cria Orders Pix no servidor usando a [API Orders](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/create-order/post) (`POST /v1/orders`) e consulta a Order (`GET /v1/orders/{id}`). Configure no ambiente privado do servidor:

- `MP_ACCESS_TOKEN`: Access Token server-side da aplicação Mercado Pago.
- `MP_WEBHOOK_SECRET`: chave secreta de assinatura configurada para as notificações de Orders no painel do Mercado Pago. Ela é usada para validar o cabeçalho `x-signature`; não é o access token.

Não use `NEXT_PUBLIC_` nestas variáveis. A documentação atual de [Criar Order](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/create-order/post) informa que a API Orders não aceita credenciais de teste: para testar no Sandbox, use usuários de teste com credenciais de produção; em Production, use as credenciais de produção correspondentes à conta/aplicação do projeto. Evite configurar um access token `TEST-...` para chamadas Orders sem validar a regra atual do Mercado Pago para sua conta/país.

### Configuração na Vercel

O arquivo `.env` local não configura as variáveis do deployment da Vercel. Configure os valores abaixo em **Project → Settings → Environment Variables**, para **Production** e também **Preview** se usar previews:

1. `DATABASE_URL`: URL **Transaction pooler**, host `...pooler.supabase.com`, porta `6543`, banco `postgres`, com `?pgbouncer=true`.
2. `DIRECT_URL`: URL **Direct connection**, host `db.<project-ref>.supabase.co`, porta `5432`. Se essa conexão não estiver disponível para seu ambiente, use a URL **Session pooler** da tela **Connect**, porta `5432`; migrations usam apenas uma conexão durante a execução.
3. Faça URL-encode de caracteres especiais na senha antes de colocá-la na URL. Não compartilhe nem registre essas URLs, pois contêm a senha.

O erro `EMAXCONNSESSION` significa que o Session Pooler esgotou seu limite de clientes de sessão (15 no erro reportado). A build antiga executava `prisma db push` a cada deploy usando esse pooler em `:5432`, causando conexões de schema concorrentes/acumuladas. Isso é limite/configuração do pooler Supabase, não erro do schema Prisma. O build não deve alterar o banco.

O repositório define `vercel.json` com o Build Command `npm run build:supabase`. Ele gera o Prisma Client para PostgreSQL e executa `next build`, sem `db push`, `migrate deploy` nem conexão ao banco. Em **Settings → Build and Deployment**, remova o Build Command personalizado antigo (`npm run db:supabase:generate && npm run db:supabase:push && next build`) ou substitua por `npm run build:supabase`; o `vercel.json` no deploy também fixa esse comando. Após publicar a alteração, faça um novo deploy e confirme nos logs que o build não executa `prisma db push`.

Para uma migration planejada: garanta que não há outra migration/deploy de schema em andamento e execute uma única vez `npm run db:supabase:migrate` em ambiente controlado com `DIRECT_URL` configurada. Depois faça o deploy normal. Não execute migrations em paralelo e não use `db:supabase:push` no banco de produção. A alteração das URLs não precisa aumentar o pool para resolver a falha no build; para runtime, use o Transaction Pooler em `DATABASE_URL`.

No projeto Vercel, abra **Settings → Environment Variables** e também configure `MP_ACCESS_TOKEN` (Access Token do Mercado Pago) e `MP_WEBHOOK_SECRET` (segredo de assinatura do webhook de Orders). Não use prefixo `NEXT_PUBLIC_`. Não copie valores secretos para logs, issues ou chats.

Marque **Production** para o domínio `gamerlucky.vercel.app`. Marque também **Preview** se for testar deploys de branches/URLs Preview; as variáveis são separadas por ambiente. Salve e faça **Redeploy** de um deployment de Production após adicionar ou alterar as variáveis: deployments existentes não recebem alterações retroativamente. Se continuar dando erro, confira o JSON do 503: `missingEnvironmentVariables` lista somente os nomes ausentes/vazios, nunca os valores. Se a lista estiver vazia, verifique se a requisição está chegando ao deployment mais recente e se as variáveis estão aplicadas ao ambiente que serve aquele domínio.

No painel do Mercado Pago, configure uma notificação Webhooks para **Orders** apontando para `https://SEU_DOMINIO/api/payments/webhook`; selecione os eventos de Orders disponíveis no painel e copie a chave secreta de assinatura para `MP_WEBHOOK_SECRET`. Em ambiente local, use um túnel HTTPS para receber notificações. A notificação apenas inicia a verificação: o servidor valida `x-signature` conforme a [documentação de notificações Orders](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/notifications) e consulta a Order à API autenticada antes de liquidar. O navegador e URLs de retorno nunca confirmam pagamento.

O preço total é calculado no servidor e a chave idempotente por pagamento permite retry sem criar cobranças distintas. Uma Order Pix cobre todos os números selecionados; os números só passam a pagos depois da confirmação `processed`/`accredited` e da validação de referência e valor. Falha de comunicação mantém a reserva e permite tentar novamente na mesma página, usando a mesma Order idempotente; cobranças pendentes não são liberadas automaticamente. A expiração/recusa confirmada pelo Mercado Pago encerra a cobrança e libera os números.

**Meios disponíveis:** Pix com QR Code e código copia-e-cola. Cartões ainda não estão implementados; exigem tokenização no navegador por MercadoPago.js/Brick ou Core Methods. Dados brutos de cartão não devem ser enviados ao backend. Configure ambos os segredos acima antes de habilitar cobranças; sem configuração, a API retorna indisponibilidade sem simular pagamento.

No dashboard do usuário, **Pagar tudo pendente** soma os valores dos números pendentes de todos os sorteios no servidor e cria uma única Order. Se existirem Orders antigas ativas, o servidor tenta cancelá-las antes de consolidar, para evitar vários QR codes válidos para os mesmos números. **Cancelar pagamentos pendentes** só libera números após confirmação do cancelamento remoto; o Mercado Pago só permite cancelar Orders em `created` ou `action_required`. Se o provedor não aceitar o cancelamento (por exemplo, Order processada ou já paga), os números permanecem reservados e o painel informa que é preciso atualizar o status. Sem transação distribuída com o Mercado Pago, falha ao cancelar remotamente nunca libera as entradas localmente.

Depois que o Pix for confirmado por webhook assinado e a Order for consultada/validada no servidor, a página do QR redireciona ao dashboard; não redireciona por retorno do navegador nem antes da confirmação.

### Diagnóstico de HTTP 401

Há dois casos distintos. Se o registro de requisição no Mercado Pago mostra que **a API do Mercado Pago respondeu 401** (operações `create_order`, `get_order` ou `cancel_order`), a chamada chegou ao provedor, mas as credenciais foram recusadas. A documentação de Orders descreve `invalid_credentials`: Access Token incorreto e ausência de suporte a credenciais de teste nesse endpoint. Verifique `MP_ACCESS_TOKEN` no escopo Vercel correto, que seja um Access Token (não Public Key) da aplicação/conta correta e siga a regra de credenciais da API Orders acima. Os logs da função registram operação, endpoint-template, status e códigos de erro allowlisted, sem token, email ou corpo bruto. O erro do checkout ao usuário é genérico.

Se, em vez disso, o status 401 aparece em **Webhooks/Notificações do Mercado Pago** para a URL `.../api/payments/webhook`, foi a aplicação que recusou a assinatura. Veja na Vercel os logs da função `api/payments/webhook`: `webhook_signature_validation` indica se `MP_WEBHOOK_SECRET` não está configurada, se o cabeçalho está ausente, ou se a assinatura está inválida/expirada. Confirme que a chave secreta das notificações daquele ambiente no Mercado Pago corresponde a `MP_WEBHOOK_SECRET` do mesmo ambiente Vercel. Nunca desabilite a validação para contornar o 401. Ao relatar o erro, informe apenas qual URL/operação retornou 401 e o código categorizado dos logs; não envie tokens, secrets, emails, nem o corpo completo do request.

## Comandos

- `npm test` — testes Jest focados.
- `npm run lint` — ESLint.
- `npm run build` — gera o cliente SQLite local e executa o build Next.js, sem conexão ao banco.
- `npm run build:supabase` — gera o cliente PostgreSQL e executa o build Next.js, sem alterar/conectar ao banco; usado pela Vercel via `vercel.json`.
- `npm run db:push` — schema SQLite.
- `npm run db:supabase:generate` — gera Prisma para PostgreSQL/Supabase.
- `npm run db:supabase:migrate` — aplica migrations Supabase pendentes; execute manualmente uma vez por mudança de schema, nunca em builds concorrentes.
- `npm run db:supabase:push` — sincroniza diretamente o schema (uso apenas em banco descartável/desenvolvimento; nunca em produção ou durante deploy).
