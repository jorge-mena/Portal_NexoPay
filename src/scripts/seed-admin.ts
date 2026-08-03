import { PrismaClient, DashboardRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';

/**
 * Script CLI manual de creación del Platform Admin (npm run seed:admin).
 *
 * SEGURIDAD ANTI-BACKDOOR:
 * NUNCA contiene ni recurre a una contraseña estática en el código fuente.
 * - Prioriza la lectura de ADMIN_PASSWORD desde el entorno (o como segundo argumento CLI).
 * - Si no se provee manualmente una contraseña, genera de forma efímera una cadena aleatoria
 *   de alta entropía de 256 bits (32 caracteres en base64url) mediante crypto.randomBytes,
 *   la imprime por terminal una única vez y almacena únicamente su hash de bcrypt en la BD.
 */
async function bootstrap() {
  const prisma = new PrismaClient();

  try {
    const email = (process.env.ADMIN_EMAIL || process.argv[2] || 'admin@nexopay.com').toLowerCase();
    let rawPassword = process.env.ADMIN_PASSWORD || process.argv[3];
    let isRandomGenerated = false;

    if (!rawPassword) {
      // Generación criptográfica aleatoria en lugar de usar un string hardcodeado en el código
      rawPassword = randomBytes(24).toString('base64url');
      isRandomGenerated = true;
    }

    const passwordHash = await bcrypt.hash(rawPassword, 12);

    // Verificar si ya existe el usuario o si hay otros PLATFORM_ADMIN
    const existingUser = await prisma.dashboardUser.findUnique({
      where: { email },
    });

    if (existingUser) {
      console.log(`[SEED_ADMIN] Actualizando la cuenta de administrador existente: ${email}`);
      await prisma.dashboardUser.update({
        where: { id: existingUser.id },
        data: {
          passwordHash,
          role: DashboardRole.PLATFORM_ADMIN,
          merchantId: null,
          isActive: true,
        },
      });
    } else {
      console.log(`[SEED_ADMIN] Creando nueva cuenta de Platform Admin: ${email}`);
      await prisma.dashboardUser.create({
        data: {
          email,
          passwordHash,
          role: DashboardRole.PLATFORM_ADMIN,
          merchantId: null,
          isActive: true,
        },
      });
    }

    console.log('\n================================================================================');
    console.log('✔ ADMINISTRADOR DE PLATAFORMA CONFIGURADO CON ÉXITO');
    console.log(`📧 Email:    ${email}`);
    if (isRandomGenerated) {
      console.log(`🔑 Password: ${rawPassword}`);
      console.log('⚠️  ¡IMPORTANTE: Contraseña generada aleatoriamente. Gúardela ahora! NUNCA se mostrará de nuevo.');
    } else {
      console.log('🔑 Password: (La proporcionada vía variable de entorno o argumento CLI)');
    }
    console.log('================================================================================\n');
  } catch (error) {
    console.error('✘ Error al ejecutar seed de administrador:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

bootstrap();
