# Gamer Lucky

Aplicação Next.js de sorteios de jogos em múltiplas plataformas, com Prisma, SQLite no desenvolvimento e PostgreSQL/Supabase em produção.

## Desenvolvimento

1. Instale Node.js 20+ e execute `npm install`.
2. Copie `.env.example` para `.env` e configure `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e um `AUTH_SECRET` aleatório com pelo menos 32 caracteres. Use as URLs do seu projeto Supabase; não compartilhe nem comite o `.env`.
3. Em um banco novo ou com migrations pendentes já verificadas, execute `npm run db:supabase:migrate`. Em banco existente, confira o histórico e siga as instruções de configuração Supabase abaixo antes de migrar.
4. Configure opcionalmente `ADMIN_EMAIL` e `ADMIN_PASSWORD`, depois execute `npm run db:seed`.
5. Execute `npm run dev`; o Prisma Client e a aplicação usarão PostgreSQL/Supabase.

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

O PostgreSQL do Supabase é o banco usado em desenvolvimento e produção. As imagens ficam no Supabase Storage; o Postgres guarda somente o caminho (`storagePath`) e o tipo MIME em `ImageAsset`. A aplicação usa a API REST do Storage apenas no servidor e não exige o SDK do Supabase.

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

   Se o banco existente não tiver histórico em `_prisma_migrations`, não rode `migrate deploy` às cegas. Faça backup e compare o schema atual com as migrations antes de marcar como aplicadas. Se o schema corresponder às três migrations anteriores (antes da coluna `Payment.provider`), faça baseline apenas nelas e depois execute `npm run db:supabase:migrate` para aplicar as migrations pendentes:

   ```sh
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261128000000_gamer_lucky
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261129000000_account_recovery_and_payment_groups
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261130000000_payment_owner
   npm run db:supabase:migrate
   ```

   Não marque migrations como aplicadas antes de confirmar o schema correspondente. Não use baseline para contornar divergências. Se o schema atual não corresponder às migrations anteriores, pare e reconcilie-o com backup e revisão antes de continuar.

### Corrigir `P2022: Payment.provider does not exist`

Esse erro significa que o código implantado consulta uma coluna que não existe no Postgres. Verifique a coluna indicada pelo `P2022` e compare o schema com todo o histórico de migrations; não assuma que basta aplicar a última migration. `20261130000000_payment_owner` adicionou `Payment.userId`; a migration de pagamentos agrupados adicionou `Entry.paymentId` e tornou `Payment.entryId` opcional. A migration atual `20261202220000_stripe_payments` preserva os IDs de cobranças de provedores anteriores e os classifica como `LEGACY`, sem apagar registros.

1. Faça um backup do banco no painel Supabase antes de alterar o schema. Em **SQL Editor**, confira se a coluna existe:

   ```sql
   SELECT column_name
   FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'Payment'
     AND column_name IN ('provider', 'userId', 'entryId');
   ```

2. Confira o histórico Prisma:

   ```sql
   SELECT migration_name, finished_at, rolled_back_at
   FROM public."_prisma_migrations"
   WHERE migration_name IN (
     '20261128000000_gamer_lucky',
     '20261129000000_account_recovery_and_payment_groups',
     '20261130000000_payment_owner',
     '20261202220000_stripe_payments',
     '20261202233000_raffle_platform_tags'
   )
   ORDER BY migration_name;
   ```

   Se `_prisma_migrations` não existir ou não refletir o estado real do banco, pare: não faça baseline/reset nem marque migrations como aplicadas às cegas. Primeiro compare todas as tabelas/colunas existentes com as migrations e reconcilie com backup.

3. Se a coluna estiver ausente e a migration que a introduziu **não** estiver registrada como concluída, aplique as migrations pendentes pelo fluxo versionado. Confirme que `DIRECT_URL` aponta para o projeto certo e use a conexão direta (ou Session Pooler em execução única). No terminal seguro/local ou job manual controlado, execute `npm run db:supabase:migrate` uma vez. Não use `DATABASE_URL` de runtime como `DIRECT_URL`, não rode `db:supabase:push`, não execute em build/deploy e não inicie duas migrations ao mesmo tempo. O comando aplica migrations pendentes pela `_prisma_migrations`.

4. Se a migration constar como concluída, mas a coluna continuar ausente (como em um histórico/schema divergente), não rode `migrate resolve` nem reaplique migrations anteriores. Depois do backup e de confirmar que o único desvio é a coluna `provider`, execute manualmente no SQL Editor do projeto correto:

   ```sql
   BEGIN;
   ALTER TABLE public."Payment" ADD COLUMN IF NOT EXISTS "provider" TEXT;
   UPDATE public."Payment"
   SET "provider" = 'LEGACY'
   WHERE "provider" IS NULL AND "providerId" IS NOT NULL;
   COMMIT;
   ```

   O `IF NOT EXISTS` permite reconciliar a coluna sem erro se ela tiver sido criada entre a inspeção e a execução; a atualização preserva a distinção dos pagamentos antigos e não toca em valores já preenchidos. Se a migration ainda estiver pendente, **não** use esse SQL manual: `migrate deploy` tentaria adicionar novamente a coluna e falharia. Se outras colunas estiverem faltando, interrompa e reconcilie o histórico/esquema migration por migration, sem `db push`.

5. Reconfira o schema e os dados legados, então faça redeploy da aplicação. O build (`npm run build:supabase`) gera o Prisma Client, mas não atualiza o banco; migrations necessárias precisam estar aplicadas antes de servir a versão que consulta as novas colunas.
5. Configure `AUTH_SECRET` (32+ caracteres aleatórios) e as variáveis Stripe descritas abaixo no ambiente do servidor. Não envie nenhuma chave privada pelo chat.

**RLS:** sim, RLS deve estar habilitado nas tabelas do banco. A migration SQL já executa `ENABLE ROW LEVEL SECURITY` para `User`, `Raffle`, `Entry`, `Payment` e `ImageAsset`, e cria políticas que negam operações aos papéis `anon` e `authenticated`. Não é necessário habilitar manualmente novamente no painel. O Prisma acessa o Postgres pelo servidor com a conexão de banco configurada; não use a chave `anon` para operações do app. Não ative `FORCE ROW LEVEL SECURITY` no usuário proprietário do banco, pois as rotas do servidor precisam operar nas tabelas.

**RLS do Storage:** o Supabase mantém RLS em `storage.objects`. Não adicione políticas públicas de escrita nem políticas para os papéis `anon`/`authenticated`. O app envia, lê e remove objetos somente por rotas server-side com a service-role key. A opção de bucket público libera somente leitura pública do bucket de imagens de sorteio; avatares permanecem privados. Não há transação distribuída entre Storage e Postgres: o app remove o novo objeto se a transação do banco falhar e registra falhas de limpeza de objetos antigos, que podem exigir remoção manual no painel.

| Tabela | Colunas |
|---|---|
| `User` | `id TEXT PK`, `name TEXT`, `email TEXT UNIQUE`, `passwordHash TEXT`, `role TEXT (USER/ADMIN)`, `instagramHandle TEXT NULL`, `xHandle TEXT NULL`, `profileCompleted BOOLEAN default false`, `avatarUrl TEXT NULL`, `avatarImageId TEXT UNIQUE NULL`, `createdAt TIMESTAMPTZ` |
| `Raffle` | `id TEXT PK`, `title TEXT`, `description TEXT`, `prize TEXT`, `platform TEXT default STEAM`, `platforms TEXT` (lista serializada), `imageUrl TEXT NULL`, `imageAssetId TEXT UNIQUE NULL`, `priceCents INTEGER`, `entryLimit INTEGER`, `status TEXT (OPEN/DRAWN/CANCELLED)`, `endsAt TIMESTAMPTZ NULL`, `winnerNumber INTEGER NULL`, `winnerUserId TEXT NULL`, `createdAt TIMESTAMPTZ`, `drawnAt TIMESTAMPTZ NULL` |
| `Entry` | `id TEXT PK`, `raffleId TEXT FK Raffle`, `userId TEXT FK User`, `paymentId TEXT NULL FK Payment` (lote novo), `number INTEGER`, `status TEXT (PENDING/PAID)`, `createdAt TIMESTAMPTZ`, `expiresAt TIMESTAMPTZ NULL`, UNIQUE `(raffleId,number)` |
| `Payment` | `id TEXT PK`, `userId TEXT NULL FK User` (dono, preservado mesmo quando entrada é liberada), `raffleId TEXT NULL`, `entryId TEXT NULL UNIQUE FK Entry` (compatibilidade de cobranças antigas), `provider TEXT NULL`, `amountCents INTEGER` (total do lote), `status TEXT (PENDING/PAID/FAILED/REFUND_PENDING/REFUNDED)`, `providerId TEXT NULL` (ID do PaymentIntent Stripe ou referência legada), `expiredAt TIMESTAMPTZ NULL`, `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` |
| `PasswordResetChallenge` | `id TEXT PK`, `email TEXT`, `codeHash TEXT`, `requestIpHash TEXT`, `attemptCount INTEGER DEFAULT 0`, `expiresAt TIMESTAMPTZ`, `consumedAt TIMESTAMPTZ NULL`, `createdAt TIMESTAMPTZ` |
| `ImageAsset` | `id TEXT PK`, `storagePath TEXT NOT NULL`, `mimeType TEXT NOT NULL`, `createdAt TIMESTAMPTZ` |

Índices: `Entry(userId,status)`, `Entry(raffleId,status)`, `Entry(paymentId)`, `Payment(userId)`, `PasswordResetChallenge(email,createdAt)`, `PasswordResetChallenge(requestIpHash,createdAt)`, `User(email)`, UNIQUE `(raffleId,number)`. `User.avatarImageId` e `Raffle.imageAssetId` referenciam `ImageAsset`.

Uma cobrança nova contém várias participações pelo `Entry.paymentId`; o PaymentIntent Stripe é pelo total e o webhook confirma o lote inteiro. `Payment.entryId` legado é mantido para pagamentos já existentes.

## Stripe — pagamentos com cartão e Pix

A aplicação usa Stripe PaymentIntents com o Payment Element do Stripe.js para oferecer cartão e Pix num formulário integrado. O total e os metadados (usuário e cobrança local) são definidos exclusivamente no servidor; dados de cartão são coletados dentro do iframe do Stripe Elements e nunca passam pelo backend Gamer Lucky. O servidor envia uma chave de idempotência estável por cobrança (`gamer-lucky-payment-<id>`), para repetir com segurança uma chamada com resultado de rede ambíguo.

O Pix está documentado pela Stripe para apresentação BRL e clientes no Brasil, com valor mínimo de R$ 0,50; a aplicação mantém o limite próprio de R$ 1,00 por checkout. Pix requer conta elegível e ativação em **Dashboard → Settings → Payment methods**. A integração permite cartão e Pix pelo PaymentIntent (`allowed_payment_method_types`) e prioriza Pix na ordem visual do Payment Element quando a Stripe o inclui como opção elegível. A tela consulta os métodos efetivamente associados à cobrança e avisa quando a Stripe omite Pix. A disponibilidade depende da elegibilidade da conta, país/categoria da empresa, moeda, modo de API keys e configuração Stripe; o código não consegue habilitar Pix por conta própria. Depois de ativar Pix no Dashboard, crie uma nova cobrança: intents já existentes não passam a oferecer métodos recém-habilitados. Nenhuma transação real foi feita neste repositório, e não há garantia de habilitação da conta. Se Stripe recusar a criação por Pix inativo/elegibilidade, a aplicação reporta falha sem confirmar pagamento. Fontes oficiais: [Pix com Payment Element](https://docs.stripe.com/payments/pix/accept-a-payment.md?payment-ui=elements), [gerenciamento e elegibilidade de métodos](https://docs.stripe.com/payments/payment-methods/integration-options) e [criação de PaymentIntent](https://docs.stripe.com/api/payment_intents/create).

Configure na Vercel → **Project → Settings → Environment Variables**:

- `STRIPE_SECRET_KEY`: chave secreta (`sk_test_...` no modo de teste ou `sk_live_...` em produção); somente servidor.
- `STRIPE_WEBHOOK_SECRET`: segredo `whsec_...` do endpoint webhook correspondente ao mesmo modo/chaves.
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`: chave publicável (`pk_test_...` ou `pk_live_...`); é destinada ao Stripe.js no navegador e não é segredo.

Use chaves de teste e webhook de teste juntos durante testes; use chaves live e o segredo live correspondente em produção. Os ambientes de Preview e Production têm variáveis independentes; após alterar qualquer variável faça redeploy. Nunca use `NEXT_PUBLIC_` em chaves secretas.

### Configurar Stripe e Vercel

1. Em Stripe Dashboard → **Developers → API keys**, copie as chaves do modo de teste para `STRIPE_SECRET_KEY` e `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. Em **Settings → Payment methods**, confirme que cartão e Pix estão disponíveis/ativados para a conta.
2. Em **Workbench → Webhooks → Create an event destination**, crie endpoint HTTPS `https://gamerlucky.vercel.app/api/payments/webhook`, formato **Snapshot**, e selecione somente `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed` e `charge.refunded`. Copie o signing secret `whsec_...` para `STRIPE_WEBHOOK_SECRET`. Um endpoint de teste e um endpoint live têm signing secrets diferentes. Para desenvolvimento local, use Stripe CLI `stripe listen --forward-to localhost:3000/api/payments/webhook` e configure o segredo emitido pela CLI.
3. Configure as três variáveis em Vercel **Production** e, se aplicável, **Preview**; Preview deve usar chaves e webhook test-mode. Configure em produção somente o conjunto live apropriado. `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET` ficam server-only.
4. Antes de publicar o novo código, faça backup e aplique as migrations Supabase pendentes com `npm run db:supabase:migrate` usando `DIRECT_URL`, uma única vez fora do build. A migration Stripe classifica pagamentos de provedores anteriores como `LEGACY` sem apagar IDs, entradas ou cobranças. Não cancele nem recrie automaticamente essas cobranças: reconcilie-as no provedor de origem.
5. Faça redeploy após a migration e confira entregas de webhook no Stripe Workbench. Um redirect ou confirmação no navegador não liquida entradas: somente `payment_intent.succeeded` com assinatura válida, PaymentIntent recuperado na API e conferência de ID, metadata, BRL e valor atualiza a cobrança. Eventos duplicados/out-of-order são protegidos por atualização condicional de `PENDING`; eventos `payment_failed` não liberam números, pois o cliente ainda pode corrigir o meio de pagamento.

Cancelamento solicitado pelo usuário cancela primeiro o PaymentIntent na Stripe e só então libera as entradas, dentro de atualização condicional; se a Stripe não confirmar o cancelamento, as reservas permanecem. Pagamentos legados de outro provedor não são cancelados pela nova integração. Uma criação ambígua pode ser repetida usando a mesma chave idempotente por até 23 horas; depois disso, o sistema bloqueia a repetição automática porque a Stripe pode remover chaves após pelo menos 24 horas, e a cobrança exige reconciliação manual.

Referências oficiais: [Pix com Payment Element](https://docs.stripe.com/payments/pix/accept-a-payment.md?payment-ui=elements), [criação de PaymentIntent](https://docs.stripe.com/api/payment_intents/create), [cancelamento de PaymentIntent](https://docs.stripe.com/api/payment_intents/cancel), [assinaturas de webhook](https://docs.stripe.com/webhooks/signature) e [idempotência](https://docs.stripe.com/api/idempotent_requests).

## Prazos, limite de números e reembolsos

Cada participante pode reservar até 35 números por sorteio, somando reservas pendentes e números pagos; o limite é revalidado dentro da transação do servidor. Para ser coerente com o plano gratuito da Vercel, cada reserva vence na próxima meia-noite de Brasília (03:00 UTC), no máximo 24 horas depois de reservada. Se o sorteio terminar antes, o prazo é reduzido ao encerramento. O administrador escolhe a data de encerramento; ela é fixada à meia-noite de Brasília na data selecionada, e o horário do controle é ignorado. O servidor rejeita encerramentos fora desse corte. O painel mostra o prazo exato em horário de Brasília. Reservas vencidas só são liberadas depois de consultar a Stripe: intents ainda abertos são cancelados primeiro, pagamentos liquidados fora do prazo são reembolsados antes de liberar os números, e qualquer estado incerto mantém a reserva bloqueada. Assim, um pagamento tardio não toma um número que já foi atribuído a outra pessoa.

O cron de Vercel executa `/api/cron/expire-reservations` diariamente às 05:00 UTC (02:00 de Brasília), duas horas depois do corte diário das reservas. A Vercel Hobby permite no máximo uma execução por dia e pode iniciá-la em qualquer momento dentro da hora agendada (até 59 minutos de imprecisão); por isso o cleanup automático ocorre cerca de 2–3 horas após o vencimento. `CRON_SECRET` autentica a chamada, mas não libera intervalos Pro; configure um valor aleatório de pelo menos 32 caracteres nas variáveis da Vercel. A rota exige `Authorization: Bearer <CRON_SECRET>`. Para não depender apenas do job diário, o dashboard, os detalhes do sorteio, novas reservas e o checkout de pagamentos pendentes reconciliam reservas vencidas no acesso. Esses caminhos consultam a Stripe antes de cancelar/liberar números; estados incertos permanecem bloqueados. Reservas pendentes antigas também têm seus prazos reduzidos para a próxima meia-noite na primeira execução do cron ou reconciliação lazy; não é necessária outra migration.

O participante pode pedir reembolso de uma cobrança Stripe paga integralmente enquanto o sorteio continua `OPEN`. O botão informa que o reembolso cobre o lote inteiro daquela cobrança. Os números só são liberados após confirmação da Stripe; enquanto o reembolso estiver pendente, ficam protegidos e o sorteio não pode ser finalizado. Sorteios finalizados não aceitam novos pedidos. Não processe reembolsos manualmente no Dashboard Stripe para contornar essas regras: reembolsos externos não são um fluxo suportado pela aplicação.

### Migration de prazos e reembolsos

Antes de publicar esta versão, faça backup do banco Supabase, confirme que `_prisma_migrations` está alinhada com o banco e aplique `20261203000000_raffle_deadlines_refunds` **uma vez**, em execução controlada fora do build/deploy, usando `DIRECT_URL`:

```sh
npm run db:supabase:migrate
```

Essa migration adiciona `Raffle.endsAt`, `Entry.expiresAt`, `Payment.expiredAt` e `Payment.raffleId`, faz backfill de prazos e adiciona status de sorteio cancelado e reembolso. O código agora recalcula prazos de reservas pendentes existentes sem estender qualquer prazo anterior e reconcilia a cobrança com a Stripe antes de liberar números. Não rode `db:supabase:push`, não resete o banco e não execute migrations simultaneamente. Se o histórico e o schema divergirem, pare e faça reconciliação com backup antes de prosseguir. Em SQLite existente, faça backup e aplique uma vez `prisma/sqlite-migrations/20261203000000_raffle_deadlines_refunds.sql`; para banco local descartável, `npm run db:push` aplica o schema atual.

### Dados de cobranças antigas

A migration `20261202220000_stripe_payments` altera somente o rótulo de provedor não-Stripe para `LEGACY`; não apaga cobranças nem entradas. As colunas antigas de checkout que já existam no Postgres permanecem fisicamente no banco, mas foram removidas dos modelos Prisma atuais e não são mais usadas. As migrations anteriores permanecem no histórico versionado; não as edite nem faça reset do banco. Reconcilie pagamentos pendentes antigos no provedor original antes de liberar números.

## Atualização de configuração e ambiente

Remova de Vercel → **Settings → Environment Variables** as variáveis do provedor anterior e configure as variáveis Stripe acima em **Production** e, se aplicável, **Preview**. Faça redeploy depois de alterar variáveis; deployments existentes não recebem novos valores retroativamente. Nunca envie credenciais pelo chat, logs ou issues.

## Build e migrations Supabase

O erro `EMAXCONNSESSION` ocorre quando o Session Pooler Supabase esgota o limite de clientes. A build da Vercel não executa `db push`: `vercel.json` usa `npm run build:supabase`, que gera o Prisma Client e executa o Next.js sem acessar ou alterar o banco. Migrations devem ser versionadas e executadas manualmente uma vez com `DIRECT_URL`, nunca em cada build ou simultaneamente em deploys concorrentes. Para runtime serverless, use `DATABASE_URL` com Transaction Pooler (`:6543`, `pgbouncer=true`) conforme a seção Supabase.

## Tags de plataforma de sorteios

Cada sorteio agora armazena várias plataformas curadas (Steam, Epic Games, GOG, Xbox, PlayStation, Nintendo, EA app, Ubisoft Connect, Battle.net, itch.io e Outra plataforma). O campo legado `Raffle.platform` permanece e guarda a primeira tag para compatibilidade; o novo `Raffle.platforms` guarda a lista serializada. A migration adiciona a coluna e copia o valor antigo, sem apagar ou recriar sorteios.

Antes de publicar o novo código em produção, faça um backup e aplique a migration Supabase **uma vez**, usando `DIRECT_URL` apropriada e depois da confirmação de que o histórico `_prisma_migrations` está alinhado: `npm run db:supabase:migrate`. Em seguida valide o schema e só então faça o deploy. Não use `db push` em produção nem execute a migration em cada build.

Para SQLite local, se o banco já existe e ainda não tem a coluna `Raffle.platforms`, faça backup do arquivo `.db` e execute `sqlite3 caminho/do/banco.db < prisma/sqlite-migrations/20261202233000_raffle_platform_tags.sql` uma única vez. Não reaplique o SQL se a coluna já existir. Para um banco de desenvolvimento descartável/novo, `npm run db:push` aplica o schema atual diretamente.

## Comandos

- `npm test` — testes Jest focados.
- `npm run lint` — ESLint.
- `npm run build` — gera o cliente SQLite local e executa o build Next.js, sem conexão ao banco.
- `npm run build:supabase` — gera o cliente PostgreSQL e executa o build Next.js, sem alterar/conectar ao banco; usado pela Vercel via `vercel.json`.
- `npm run db:push` — schema SQLite.
- `npm run db:supabase:generate` — gera Prisma para PostgreSQL/Supabase.
- `npm run db:supabase:migrate` — aplica migrations Supabase pendentes; execute manualmente uma vez por mudança de schema, nunca em builds concorrentes.
- `npm run db:supabase:push` — sincroniza diretamente o schema (uso apenas em banco descartável/desenvolvimento; nunca em produção ou durante deploy).
