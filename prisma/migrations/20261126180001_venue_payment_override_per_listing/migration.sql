-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "venuePaymentOverride" BOOLEAN;

-- AlterTable
ALTER TABLE "Promotion" ADD COLUMN     "venuePaymentOverride" BOOLEAN;

-- AlterTable
ALTER TABLE "TicketType" ADD COLUMN     "venuePaymentOverride" BOOLEAN;
