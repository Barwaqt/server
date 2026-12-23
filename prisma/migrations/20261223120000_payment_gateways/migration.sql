-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "gateway" TEXT;

-- CreateTable
CREATE TABLE "PaymentGateway" (
    "gateway" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentGateway_pkey" PRIMARY KEY ("gateway")
);

-- CreateTable
CREATE TABLE "GatewayAttempt" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "gateway" TEXT NOT NULL,
    "txnRef" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "responseCode" TEXT NOT NULL DEFAULT '',
    "responseNote" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GatewayAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayAttempt_txnRef_key" ON "GatewayAttempt"("txnRef");

-- CreateIndex
CREATE INDEX "GatewayAttempt_paymentId_createdAt_idx" ON "GatewayAttempt"("paymentId", "createdAt");

-- AddForeignKey
ALTER TABLE "GatewayAttempt" ADD CONSTRAINT "GatewayAttempt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
