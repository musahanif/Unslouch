"use client";

import { Suspense } from "react";
import { PairingFlow } from "@/modules/devices/PairingFlow";

export default function PairingPage() {
  return (
    <Suspense fallback={<section className="screen" />}>
      <PairingFlow />
    </Suspense>
  );
}
