import { z } from "zod";
import { assignmentTextLimit, assignmentTitleLimit } from "./tutor";
import { tutorLevels } from "./tutor-settings";

export const personalLessonKinds = [
  "warmup",
  "vocabulary",
  "retelling",
  "discussion",
  "roleplay",
] as const;

const personalExercise = z
  .object({
    kind: z.enum(personalLessonKinds),
    prompt: z.string().trim().min(1).max(550),
    focus: z.string().trim().min(1).max(240),
  })
  .strict();

export const personalTutorLesson = z
  .object({
    title: z.string().trim().min(1).max(assignmentTitleLimit),
    goal: z.string().trim().min(1).max(360),
    vocabulary: z
      .array(
        z
          .object({
            phrase: z.string().trim().min(1).max(100),
            meaning: z.string().trim().min(1).max(180),
            example: z.string().trim().min(1).max(220),
          })
          .strict(),
      )
      .min(3)
      .max(6),
    exercises: z.array(personalExercise).length(personalLessonKinds.length),
    homework: z.string().trim().min(1).max(700),
  })
  .strict()
  .superRefine((lesson, context) => {
    const kinds = lesson.exercises.map((exercise) => exercise.kind);
    if (new Set(kinds).size !== personalLessonKinds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exercises"],
        message: "Each speaking exercise must have a different kind.",
      });
    }
  });

export const personalTutorLessonRequest = z.object({
  userId: z.string().uuid(),
  level: z.enum(tutorLevels),
  title: z.string().trim().max(assignmentTitleLimit).optional(),
  sourceText: z.string().trim().min(1).max(assignmentTextLimit),
});

export type PersonalTutorLesson = z.infer<typeof personalTutorLesson>;

export function personalLessonText(lesson: PersonalTutorLesson) {
  const vocabulary = lesson.vocabulary.map(
    (item) => `• ${item.phrase} — ${item.meaning}\n  Example: “${item.example}”`,
  );
  const kinds = new Map(personalLessonKinds.map((kind, index) => [kind, index]));
  const exercises = [...lesson.exercises].sort(
    (a, b) => (kinds.get(a.kind) ?? 0) - (kinds.get(b.kind) ?? 0),
  );

  return [
    `Цель урока: ${lesson.goal}`,
    "Полезные слова и фразы:",
    ...vocabulary,
    "Разговорная практика:",
    ...exercises.map((exercise, index) => `${index + 1}. ${exercise.prompt}\nФокус: ${exercise.focus}`),
    `Домашнее задание:\n${lesson.homework}`,
  ].join("\n\n");
}