-- AlterEnum
ALTER TYPE "OrderPaymentMethod" ADD VALUE 'PAGO_PRESENCIAL';

-- AlterEnum
ALTER TYPE "WorkerPermission" ADD VALUE 'CONFIRM_VENUE_PAYMENT';

-- AlterTable
ALTER TABLE "Club" ADD COLUMN     "acceptsVenuePayment" BOOLEAN NOT NULL DEFAULT false;
