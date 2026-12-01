-- CreateTable
CREATE TABLE "DeviceClaimToken" (
    "device_claim_token_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "serial_number" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceClaimToken_pkey" PRIMARY KEY ("device_claim_token_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceClaimToken_token_hash_key" ON "DeviceClaimToken"("token_hash");

-- CreateIndex
CREATE INDEX "DeviceClaimToken_user_id_device_id_idx" ON "DeviceClaimToken"("user_id", "device_id");

-- CreateIndex
CREATE INDEX "DeviceClaimToken_expires_at_idx" ON "DeviceClaimToken"("expires_at");

-- AddForeignKey
ALTER TABLE "DeviceClaimToken" ADD CONSTRAINT "DeviceClaimToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceClaimToken" ADD CONSTRAINT "DeviceClaimToken_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "Device"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;
