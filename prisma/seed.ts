import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../lib/password";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.info("Admin seed skipped: set ADMIN_EMAIL and ADMIN_PASSWORD.");
    return;
  }
  if (password.length < 12 || password.length > 128) {
    throw new Error("ADMIN_PASSWORD must contain between 12 and 128 characters.");
  }
  await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: {
      name: "Administrador",
      email,
      passwordHash: await hashPassword(password),
      role: "ADMIN",
    },
  });
  console.info(`Admin user configured: ${email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
