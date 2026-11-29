"use client";

import { Suspense, use } from "react";
import { ExerciseDetailView } from "@/modules/exercises/ExerciseDetailView";

export default function ExerciseDetailPage({
  params,
}: {
  params: Promise<{ exerciseId: string }>;
}) {
  const { exerciseId } = use(params);
  return (
    <Suspense fallback={<section className="screen" />}>
      <ExerciseDetailView exerciseId={exerciseId} />
    </Suspense>
  );
}
