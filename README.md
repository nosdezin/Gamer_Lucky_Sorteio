# Gamer Lucky

Aplicação de sorteios de chaves de jogos Steam e Epic Games com Next.js, TypeScript, Prisma e SQLite. A camada de domínio usa `lib/db.ts` e Prisma como limite de persistência; nenhuma regra de negócio depende de chamadas diretas ao Supabase.

## Desenvolvimento

1. Instale Node.js 20+ e execute `npm install`.
2. Copie `.env.example` para `.env` e defina um `AUTH_SECRET` aleatório com pelo menos 32 caracteres. `DATABASE_URL="file:./dev.db"` usa SQLite local.
3. Execute `npm run db:push`, opcionalmente configure `ADMIN_EMAIL` e `ADMIN_PASSWORD` e rode `npm run db:seed` para criar/promover o administrador.
4. Rode `npm run dev`. Acesse `/`, `/register`, `/login` e `/admin/login`.

O cadastro público cria somente contas de usuário. Administradores são criados/promovidos apenas pelo seed com acesso ao ambiente do servidor. Senhas de 12 a 128 caracteres são validadas no servidor e armazenadas com scrypt; caracteres especiais são aceitos. As rotas consultam novamente o usuário e seu papel no banco antes de autorizar operações. O perfil em `/perfil` permite editar nome, telefone/WhatsApp e enviar/remover foto do avatar.

## Persistência e imagens

O SQLite é o banco de desenvolvimento padrão. O acesso e as transações usam Prisma, com consultas parametrizadas pelo ORM; a camada da aplicação não executa SQL concatenado nem utiliza o SDK do Supabase. As fotos enviadas (PNG, JPG ou WebP) são validadas no servidor e armazenadas como bytes no modelo `ImageAsset` do banco, com limite de 2 MB para avatar e 5 MB para foto de sorteio. Assim, imagens locais persistem junto com o arquivo SQLite depois de reiniciar o servidor. A rota de imagens escolhe acesso privado para avatares e público para imagens de sorteios, e os uploads ignoram nomes de arquivo para armazenamento.

Para produção no Supabase, use um projeto PostgreSQL: troque o `provider` do datasource Prisma para `postgresql`, configure `DATABASE_URL` com a connection string do Supabase, gere/aplique o schema com Prisma e mantenha as operações da aplicação através do cliente `lib/db.ts`. SQLite e PostgreSQL exigem geração do cliente Prisma para o provider escolhido; os bytes ficam no banco em ambos os casos, sem dependência de disco local ou de um serviço de arquivos. BLOBs no banco são simples e confiáveis para este app e seus limites de upload; com volume alto de imagens, armazenamento de objetos (por exemplo, bucket Supabase Storage) reduziria o crescimento de backups e do banco.

As imagens dos sorteios aparecem em cartões com cerca de 350 × 170 px e em detalhes com até 690 × 280 px. Recomendação: **2000 × 900 px (20:9)**, em WebP ou JPEG, com o assunto principal centralizado para tolerar os recortes responsivos. O formulário de criação mostra uma prévia local antes do envio.

## Sync Pay

Não há credenciais ou contrato oficial do Sync Pay fornecidos neste projeto, portanto pagamentos não são simulados. Sem `SYNCPAY_CREATE_PAYMENT_URL` e `SYNCPAY_API_TOKEN`, a participação em sorteios pagos retorna estado de integração indisponível e não reserva número.

Para habilitar o adaptador, configure a URL HTTPS de criação de cobrança e token do lojista. O adaptador envia `POST` JSON `{ "amount": 12.34, "currency": "BRL", "reference_id": "<id interno>", "description": "..." }` com `Authorization: Bearer <token>` e espera `{ "id": "<id do provedor>", "qr_code": "<Pix copia e cola>", "qr_code_image": "data:image/png;base64,..." }`; `qr_code_image` é opcional e o QR é gerado localmente a partir de `qr_code`. Confirme e mapeie esse contrato para a documentação/conta Sync Pay da sua operação antes de apontar para produção.

Configure `SYNCPAY_WEBHOOK_SECRET` para autenticar notificações. O webhook `POST /api/payments/webhook` recebe `x-syncpay-signature: sha256=<HMAC-SHA256 do corpo bruto>` e JSON `{ "reference_id": "<id interno do pagamento>", "status": "paid" | "failed" }`. Eventos só alteram pagamentos pendentes; atualizações de pagamento e participação são transacionais.

## Comandos

- `npm test` — testes focados de validação, sorteio e assinatura de webhook.
- `npm run build` — gera o cliente Prisma e compila Next.js.
- `npm run db:push` — sincroniza schema com o banco SQLite de desenvolvimento.

Em produção, defina `DATABASE_URL`, `AUTH_SECRET`, as variáveis Sync Pay e utilize HTTPS. Para migrar de SQLite para Supabase/PostgreSQL, altere o provider e a URL no Prisma, gere/aplique migrações e mantenha o domínio usando os repositórios Prisma existentes.
