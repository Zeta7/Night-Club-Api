// Crea (o actualiza) las cuentas de demostracion que se entregan en las
// "notas para el revisor" de App Store Connect / Play Console, porque el
// login real es por telefono + codigo SMS y los revisores no pueden
// recibir ese codigo.
//
// Crea 3 cuentas YA verificadas y activas (sin pasar por el flujo de OTP):
//   - Cliente: compra, carrito, QR, billetera, perfil.
//   - Negocio (ADMIN): administra un club de demo con un par de productos,
//     para que el panel de negocio no se vea vacio.
//   - Trabajador: asignado al mismo club de demo, con permisos de
//     validacion, para probar el modo trabajador / escaner.
//
// Idempotente: se puede volver a ejecutar sin duplicar datos (upsert por
// telefono / por club).
//
// Uso:
//   node --env-file=.env scripts/seed-review-demo-accounts.cjs
//
// Por seguridad, antes de escribir imprime a que base de datos (host) va a
// escribir y exige la variable de entorno CONFIRM_SEED=yes para continuar,
// para evitar correrlo sin querer contra un ambiente equivocado.

const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient, UserRole, UserStatus, ClubStatus, ClubWorkerStatus, WorkerPermission } = require('@prisma/client');
const bcrypt = require('bcrypt');

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL no esta configurado.');
assertConfirmed();

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DEMO_PASSWORD = process.env.REVIEW_DEMO_PASSWORD || 'BeerryReview#2026';
const DEMO_CLUB_NAME = 'Beerry Demo Club';

const ACCOUNTS = {
  customer: { phoneCountryCode: '+51', phoneNumber: '900000001', fullName: 'Beerry Review Cliente', role: UserRole.CUSTOMER },
  admin: { phoneCountryCode: '+51', phoneNumber: '900000002', fullName: 'Beerry Review Negocio', role: UserRole.ADMIN },
  worker: { phoneCountryCode: '+51', phoneNumber: '900000003', fullName: 'Beerry Review Trabajador', role: UserRole.WORKER },
};

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const customer = await upsertVerifiedUser(ACCOUNTS.customer, passwordHash);
  const admin = await upsertVerifiedUser(ACCOUNTS.admin, passwordHash);
  const worker = await upsertVerifiedUser(ACCOUNTS.worker, passwordHash);

  const club = await prisma.club.upsert({
    where: { id: await demoClubId() },
    create: {
      id: await demoClubId(),
      name: DEMO_CLUB_NAME,
      description: 'Club de demostracion para revision de tiendas. No es un negocio real.',
      type: 'club',
      status: ClubStatus.ACTIVE,
    },
    update: {
      name: DEMO_CLUB_NAME,
      status: ClubStatus.ACTIVE,
    },
  });

  await prisma.clubAdmin.upsert({
    where: { clubId_userId: { clubId: club.id, userId: admin.id } },
    create: { clubId: club.id, userId: admin.id },
    update: {},
  });

  await prisma.clubWorker.upsert({
    where: { clubId_userId: { clubId: club.id, userId: worker.id } },
    create: {
      clubId: club.id,
      userId: worker.id,
      roleLabel: 'Puerta (demo)',
      status: ClubWorkerStatus.ACTIVE,
      permissions: [
        WorkerPermission.VALIDATE_TICKETS,
        WorkerPermission.VALIDATE_PRODUCTS,
        WorkerPermission.VALIDATE_PROMOTIONS,
        WorkerPermission.VIEW_CAPACITY,
      ],
    },
    update: {
      status: ClubWorkerStatus.ACTIVE,
      permissions: [
        WorkerPermission.VALIDATE_TICKETS,
        WorkerPermission.VALIDATE_PRODUCTS,
        WorkerPermission.VALIDATE_PROMOTIONS,
        WorkerPermission.VIEW_CAPACITY,
      ],
    },
  });

  await seedDemoProducts(club.id);

  printSummary();
}

async function upsertVerifiedUser(spec, passwordHash) {
  return prisma.user.upsert({
    where: {
      phoneCountryCode_phoneNumber: {
        phoneCountryCode: spec.phoneCountryCode,
        phoneNumber: spec.phoneNumber,
      },
    },
    create: {
      phoneCountryCode: spec.phoneCountryCode,
      phoneNumber: spec.phoneNumber,
      phoneVerifiedAt: new Date(),
      passwordHash,
      fullName: spec.fullName,
      role: spec.role,
      status: UserStatus.ACTIVE,
    },
    update: {
      phoneVerifiedAt: new Date(),
      passwordHash,
      fullName: spec.fullName,
      role: spec.role,
      status: UserStatus.ACTIVE,
    },
  });
}

// Id deterministico (no aleatorio) para que el club de demo sea idempotente
// entre corridas sin tener que buscarlo primero por nombre.
async function demoClubId() {
  const { createHash } = require('node:crypto');
  const hash = createHash('sha1').update('beerry-review-demo-club-v1').digest('hex');
  return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

async function seedDemoProducts(clubId) {
  const demoProducts = [
    { name: 'Cerveza artesanal (demo)', priceCents: 1500, stockQuantity: 100 },
    { name: 'Combo trago + piqueo (demo)', priceCents: 4500, stockQuantity: 50 },
  ];
  for (const product of demoProducts) {
    const existing = await prisma.product.findFirst({ where: { clubId, name: product.name } });
    if (existing) {
      await prisma.product.update({ where: { id: existing.id }, data: product });
    } else {
      await prisma.product.create({ data: { clubId, ...product } });
    }
  }
}

function assertConfirmed() {
  const url = new URL(process.env.DATABASE_URL);
  console.log(`\nEste script va a crear/actualizar cuentas de demo en: ${url.hostname}/${url.pathname.replace('/', '')}`);
  if (process.env.CONFIRM_SEED !== 'yes') {
    throw new Error(
      'Por seguridad, vuelve a ejecutar con CONFIRM_SEED=yes una vez que confirmes que DATABASE_URL apunta al ambiente correcto (staging/prod que se enviara a revision).',
    );
  }
}

function printSummary() {
  console.log('\nCuentas de revision listas:\n');
  for (const [label, spec] of Object.entries(ACCOUNTS)) {
    console.log(`  ${label}: ${spec.phoneCountryCode} ${spec.phoneNumber} / contraseña: ${DEMO_PASSWORD}`);
  }
  console.log(
    `\nEl negocio y el trabajador estan vinculados a "${DEMO_CLUB_NAME}". Pega estos datos en las notas para el revisor de App Store Connect y Play Console (no las publiques en ningun otro lugar).`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
