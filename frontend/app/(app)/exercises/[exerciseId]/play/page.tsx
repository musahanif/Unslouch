"use client";

import { Suspense, use } from "react";
import { ExercisePlayerView } from "@/modules/exercises/ExercisePlayerView";

export default function ExercisePlayerPage({
  params,
}: {
  params: Promise<{ exerciseId: string }>;
}) {
  const { exerciseId } = use(params);
  return (
    <Suspense fallback={<section className="screen" />}>
      <ExercisePlayerView exerciseId={exerciseId} />
    </Suspense>
  );
}
