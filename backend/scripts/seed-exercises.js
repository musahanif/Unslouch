import { prisma, disconnectDB } from "../src/config/db.js";

const EXERCISES = [
  {
    code: "POSTURE_RESET",
    title: "Seated Posture Reset & Shoulder Blade Squeeze",
    description:
      "A gentle posture-break drill to release forward-rounded shoulders after prolonged sitting slouch.",
    target_area: "Upper Back & Shoulders",
    difficulty_level: "BEGINNER",
    duration_sec: 120,
    instructions:
      "Sit tall with both feet flat. Gently draw your chin back, roll your shoulders down and back, and squeeze your shoulder blades together for 5 seconds. Relax and repeat 8 times.",
    safety_note:
      "Keep movements slow and pain-free. Do not force your neck or shoulders.",
    image_url: "/assets/exercises/posture-reset.jpg",
  },
  {
    code: "UPPER_BACK_MOBILITY",
    title: "Gentle Thoracic Extension & Chest Opener",
    description:
      "Light upper-back mobility to counter sustained forward flexion during desk work.",
    target_area: "Thoracic Spine & Chest",
    difficulty_level: "BEGINNER",
    duration_sec: 150,
    instructions:
      "Stand or sit upright, clasp hands loosely behind your lower back or rest hands on hips, gently lift your chest while breathing in smoothly for 4 seconds. Repeat 6 times.",
    safety_note:
      "Avoid arching your lower back excessively. Stop immediately if you feel sharp pain.",
    image_url: "/assets/exercises/upper-back-mobility.jpg",
  },
  {
    code: "BEND_AWARENESS",
    title: "Hip-Hinge & Bending Awareness Drill",
    description:
      "Movement-awareness practice for bending from the hips rather than rounding the spine.",
    target_area: "Lower Back & Core",
    difficulty_level: "BEGINNER",
    duration_sec: 120,
    instructions:
      "Stand with knees slightly soft and light core engagement. Hinge slowly forward a few degrees at the hips while keeping your spine long, then return upright. Repeat 8 times.",
    safety_note:
      "Keep range of motion small and controlled. Stop if any back discomfort occurs.",
    image_url: "/assets/exercises/bend-awareness.jpg",
  },
  {
    code: "BREATHING_ALIGNMENT",
    title: "Standing Break & Diaphragmatic Alignment",
    description:
      "Short standing recovery break with slow breathing to reinforce neutral upright alignment.",
    target_area: "Full Spine & Core",
    difficulty_level: "BEGINNER",
    duration_sec: 180,
    instructions:
      "Stand upright with weight balanced evenly on both feet. Place one hand on your ribs and inhale slowly for 4 seconds, exhale for 6 seconds for 6–8 breaths.",
    safety_note: "Stop and sit down if you feel lightheaded or uncomfortable.",
    image_url: "/assets/exercises/breathing-alignment.jpg",
  },
];

try {
  for (const item of EXERCISES) {
    await prisma.exercise.upsert({
      where: { code: item.code },
      update: item,
      create: item,
    });
  }
  console.log(`Seeded ${EXERCISES.length} curated exercises.`);
} catch (error) {
  console.error("Failed to seed exercises:", error);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
