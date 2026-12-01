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

   Se o banco existente não tiver histórico em `_prisma_migrations`, não rode `migrate deploy` às cegas. Faça backup e compare o schema atual com as migrations antes de marcar como aplicadas. Se o schema corresponder às três migrations anteriores (antes da coluna `Payment.provider`), faça baseline apenas nelas e depois execute `npm run db:supabase:migrate` para adicionar a migration LivePix:

   ```sh
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261128000000_gamer_lucky
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261129000000_account_recovery_and_payment_groups
   npx prisma migrate resolve --schema prisma/schema.supabase.prisma --applied 20261130000000_payment_owner
   npm run db:supabase:migrate
   ```

   Não marque `20261130210000_livepix_provider` como aplicada antes de confirmar que a coluna `Payment.provider` existe e que os valores antigos foram preservados como `LEGACY`. Não use baseline para contornar divergências. Se o schema atual não corresponder às migrations anteriores, pare e reconcilie-o com backup e revisão antes de continuar.
5. Configure `AUTH_SECRET` (32+ caracteres aleatórios) e as variáveis do LivePix descritas abaixo no ambiente do servidor. Não envie nenhuma chave privada pelo chat.

**RLS:** sim, RLS deve estar habilitado nas tabelas do banco. A migration SQL já executa `ENABLE ROW LEVEL SECURITY` para `User`, `Raffle`, `Entry`, `Payment` e `ImageAsset`, e cria políticas que negam operações aos papéis `anon` e `authenticated`. Não é necessário habilitar manualmente novamente no painel. O Prisma acessa o Postgres pelo servidor com a conexão de banco configurada; não use a chave `anon` para operações do app. Não ative `FORCE ROW LEVEL SECURITY` no usuário proprietário do banco, pois as rotas do servidor precisam operar nas tabelas.

**RLS do Storage:** o Supabase mantém RLS em `storage.objects`. Não adicione políticas públicas de escrita nem políticas para os papéis `anon`/`authenticated`. O app envia, lê e remove objetos somente por rotas server-side com a service-role key. A opção de bucket público libera somente leitura pública do bucket de imagens de sorteio; avatares permanecem privados. Não há transação distribuída entre Storage e Postgres: o app remove o novo objeto se a transação do banco falhar e registra falhas de limpeza de objetos antigos, que podem exigir remoção manual no painel.

| Tabela | Colunas |
|---|---|
| `User` | `id TEXT PK`, `name TEXT`, `email TEXT UNIQUE`, `passwordHash TEXT`, `role TEXT (USER/ADMIN)`, `instagramHandle TEXT NULL`, `xHandle TEXT NULL`, `profileCompleted BOOLEAN default false`, `avatarUrl TEXT NULL`, `avatarImageId TEXT UNIQUE NULL`, `createdAt TIMESTAMPTZ` |
| `Raffle` | `id TEXT PK`, `title TEXT`, `description TEXT`, `prize TEXT`, `platform TEXT default STEAM`, `imageUrl TEXT NULL`, `imageAssetId TEXT UNIQUE NULL`, `priceCents INTEGER`, `entryLimit INTEGER`, `status TEXT (OPEN/DRAWN)`, `winnerNumber INTEGER NULL`, `winnerUserId TEXT NULL`, `createdAt TIMESTAMPTZ`, `drawnAt TIMESTAMPTZ NULL` |
| `Entry` | `id TEXT PK`, `raffleId TEXT FK Raffle`, `userId TEXT FK User`, `paymentId TEXT NULL FK Payment` (lote novo), `number INTEGER`, `status TEXT (PENDING/PAID)`, `createdAt TIMESTAMPTZ`, UNIQUE `(raffleId,number)` |
| `Payment` | `id TEXT PK`, `userId TEXT NULL FK User` (dono, preservado mesmo quando entrada é liberada), `entryId TEXT NULL UNIQUE FK Entry` (compatibilidade de cobranças antigas), `provider TEXT NULL`, `amountCents INTEGER` (total do lote), `status TEXT (PENDING/PAID/FAILED)`, `providerId TEXT NULL`, `pixPayload TEXT NULL` (checkout URL), `qrCodeDataUrl TEXT NULL` (QR para o checkout), `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` |
| `PasswordResetChallenge` | `id TEXT PK`, `email TEXT`, `codeHash TEXT`, `requestIpHash TEXT`, `attemptCount INTEGER DEFAULT 0`, `expiresAt TIMESTAMPTZ`, `consumedAt TIMESTAMPTZ NULL`, `createdAt TIMESTAMPTZ` |
| `ImageAsset` | `id TEXT PK`, `storagePath TEXT NOT NULL`, `mimeType TEXT NOT NULL`, `createdAt TIMESTAMPTZ` |

Índices: `Entry(userId,status)`, `Entry(raffleId,status)`, `Entry(paymentId)`, `Payment(userId)`, `PasswordResetChallenge(email,createdAt)`, `PasswordResetChallenge(requestIpHash,createdAt)`, `User(email)`, UNIQUE `(raffleId,number)`. `User.avatarImageId` e `Raffle.imageAssetId` referenciam `ImageAsset`.

Uma cobrança nova contém várias participações pelo `Entry.paymentId`; a cobrança PIX única é pelo total e o webhook confirma o lote inteiro. `Payment.entryId` legado é mantido para pagamentos já existentes.

## LivePix — checkout de pagamentos

A aplicação usa a [API REST oficial do LivePix](https://docs.livepix.gg/api), especificação [OpenAPI](https://api.livepix.gg/open-api.json). O checkout é hospedado pelo LivePix: `POST https://api.livepix.gg/v2/payments` recebe `amount` em centavos, `currency: "BRL"` e `redirectUrl`, e responde com `data.reference` e a URL `checkout.livepix.gg`. O sistema cria um único checkout para o total pendente de todas as participações. O QR exibido abre esse checkout hospedado; não é um Pix copia-e-cola emitido diretamente pelo nosso servidor.

O token é obtido pelo OAuth2 Client Credentials em `https://oauth.livepix.gg/oauth2/token`, usando os escopos `payments:write`, `payments:read` e `account:read`. O token é mantido em cache em memória até próximo da expiração; a aplicação não solicita um token novo por cada chamada. Configure somente no servidor:

- `LIVEPIX_CLIENT_ID`: ID da aplicação LivePix.
- `LIVEPIX_CLIENT_SECRET`: segredo da aplicação LivePix.
- `APP_URL`: URL pública de retorno, por exemplo `https://gamerlucky.vercel.app`; em produção precisa ser HTTPS.

Nunca use prefixo `NEXT_PUBLIC_` para credenciais. O total e a URL de retorno são construídos no servidor. A página de retorno não marca o pagamento como concluído: polling e callback consultam os dados do pagamento autenticando-se na API, e conferem referência, moeda e total antes de liquidar entradas.

### Configurar LivePix e Vercel

1. Na conta LivePix, crie uma aplicação nas configurações de desenvolvedor e habilite as permissões OAuth `payments:write`, `payments:read` e `account:read`. Copie o ID e o segredo da aplicação diretamente para `LIVEPIX_CLIENT_ID` e `LIVEPIX_CLIENT_SECRET` em Vercel → **Project → Settings → Environment Variables**. Configure também `APP_URL=https://gamerlucky.vercel.app`. Marque **Production** e, se usar previews, **Preview**; os ambientes são independentes.
2. Publique o código e aplique a migration descrita na configuração Supabase, faça um deployment/redeploy e confira os logs da função sem expor credenciais. A aplicação usa as credenciais de sua conta; qualquer disponibilidade de modo sandbox/teste depende do que o LivePix habilita para a aplicação. A API aberta consultada não descreve um endpoint sandbox separado.
3. Configure o webhook no LivePix para `https://gamerlucky.vercel.app/api/payments/webhook`. A API documenta `POST /v2/webhooks` com `{ "url": "..." }` e exige escopo `webhooks`; pode haver no máximo três endpoints por aplicação. Use a documentação/API oficial com uma credencial OAuth autorizada nesse escopo para registrar a URL. O callback documentado usa evento `new`, `resource.type: "payment"` e contém IDs de usuário/aplicação, ID de pagamento e referência.
4. A API pública consultada não documenta assinatura HMAC, segredo de webhook nem cabeçalho de assinatura. Por isso, callback é tratado somente como um gatilho não confiável: o servidor confere o ID da aplicação, consulta `/v2/account`, e busca o pagamento por ID em `/v2/payments/{paymentId}` antes de liquidar; exige que usuário, referência, moeda e valor coincidam. O status também é reconciliado via `GET /v2/payments?reference=...` seguido da consulta de detalhes. A URL de retorno do checkout nunca confirma pagamento.
5. Para publicar a migração de dados no Supabase, faça backup e execute uma única vez `npm run db:supabase:migrate` com `DIRECT_URL` configurada, antes do deploy que usa o novo campo `Payment.provider`. Para desenvolvimento SQLite, execute `npm run db:push`. Não execute migrations em paralelo com builds.

### Limites relevantes do contrato LivePix

- **Cancelamento:** a API aberta documenta iniciar solicitação, listar pagamentos recebidos e consultar pagamento; não documenta cancelar checkout/pedido nem encerrar uma solicitação pendente. Assim, a aplicação só libera reservas locais que ainda não foram enviadas ao LivePix. Após receber a referência/checkout, os números permanecem reservados até uma confirmação recebida; a interface desativa o cancelamento e informa a limitação. Fechar a página do checkout não é interpretado como cancelamento.
- **Idempotência:** o endpoint de criação documentado não aceita referência fornecida pelo cliente nem descreve uma chave idempotente. A aplicação usa um claim transacional por pagamento para impedir duas criações concorrentes, reutiliza checkouts já registrados e bloqueia uma nova tentativa quando o resultado da chamada externa é ambíguo. Se a conexão cair depois de o LivePix aceitar uma solicitação, a reserva fica bloqueada para reconciliação manual, pois não há chave do provedor documentada para repetir com segurança.
- **Status:** a listagem de `/v2/payments` representa pagamentos recebidos e não informa uma transição de expiração/recusa para solicitações de checkout. A ausência na lista não autoriza marcar como cancelado nem liberar os números; em caso de dúvida, mantenha a reserva e contate o suporte LivePix.
- **Pagamentos antigos:** a migration marca como `LEGACY` pagamentos antigos que já possuam `providerId`. Eles não serão consultados/cancelados automaticamente pela nova integração, e seus números não serão liberados nem cobrados novamente. Antes de desativar o provedor anterior, reconcilie/cancele as cobranças antigas por lá; depois, contate o suporte para revisar qualquer reserva ainda pendente.

## Atualização de configuração e ambiente

Remova de Vercel → **Settings → Environment Variables** as variáveis do gateway anterior e configure apenas as credenciais LivePix acima, tanto em **Production** quanto em **Preview** se aplicável. Faça redeploy depois de alterar variáveis; deployments existentes não recebem novos valores retroativamente. Nunca envie credenciais pelo chat, logs ou issues.

## Build e migrations Supabase

O erro `EMAXCONNSESSION` ocorre quando o Session Pooler Supabase esgota o limite de clientes. A build da Vercel não executa `db push`: `vercel.json` usa `npm run build:supabase`, que gera o Prisma Client e executa o Next.js sem acessar ou alterar o banco. Migrations devem ser versionadas e executadas manualmente uma vez com `DIRECT_URL`, nunca em cada build ou simultaneamente em deploys concorrentes. Para runtime serverless, use `DATABASE_URL` com Transaction Pooler (`:6543`, `pgbouncer=true`) conforme a seção Supabase.

## Comandos

- `npm test` — testes Jest focados.
- `npm run lint` — ESLint.
- `npm run build` — gera o cliente SQLite local e executa o build Next.js, sem conexão ao banco.
- `npm run build:supabase` — gera o cliente PostgreSQL e executa o build Next.js, sem alterar/conectar ao banco; usado pela Vercel via `vercel.json`.
- `npm run db:push` — schema SQLite.
- `npm run db:supabase:generate` — gera Prisma para PostgreSQL/Supabase.
- `npm run db:supabase:migrate` — aplica migrations Supabase pendentes; execute manualmente uma vez por mudança de schema, nunca em builds concorrentes.
- `npm run db:supabase:push` — sincroniza diretamente o schema (uso apenas em banco descartável/desenvolvimento; nunca em produção ou durante deploy).
