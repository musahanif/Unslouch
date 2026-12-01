"use client";

import { use } from "react";
import { SessionSummaryView } from "@/modules/sessions/SessionSummaryView";

export default function SessionSummaryPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(params);
  return <SessionSummaryView sessionId={sessionId} />;
}
