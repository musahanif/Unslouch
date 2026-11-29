"use client";

import { use } from "react";
import { PreviewScreenView } from "@/modules/preview/PreviewScreenView";

export default function PreviewPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  return <PreviewScreenView slug={slug} />;
}
