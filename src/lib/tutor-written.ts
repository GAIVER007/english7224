import { z } from "zod";
import {
  discussionMaterial,
  hasTutorNotes,
  tutorSettings,
  writtenExchange,
  writtenMessageLimit,
  type CallAssignment,
  type TeacherAssignment,
  type TutorLesson,
  type TutorSelection,
} from "./tutor";

const lessonOpening = z.object({
  resumeFrom: z.string().max(320).optional(),
  draft: z.string().max(writtenMessageLimit).optional(),
});
export type LessonOpening = z.infer<typeof lessonOpening>;
export type TakeLessonOpening = (
  selection: TutorSelection,
  step: number,
) => LessonOpening | undefined;

export const writtenRequest = tutorSettings.extend({
  userId: z.string().uuid(),
  spoken: z.literal(true).optional(),
  opening: lessonOpening.optional(),
  assignment: discussionMaterial.optional(),
  step: z.number().int().nonnegative(),
  history: z.array(writtenExchange).max(4),
  question: z.string().trim().min(1).max(writtenMessageLimit),
});

// Keep unnumbered material together, including reading passages and word banks.
export function worksheet(text: string) {
  const sections = text.trim().split(/\n(?=[ \t]*(?:\d{1,3}[.)]|\(\d{1,3}\))[ \t]+)/u);
  const intro =
    sections.length > 1 && !/^\s*(?:\d{1,3}[.)]|\(\d{1,3}\))\s/.test(sections[0]!)
      ? sections.shift()!
      : "";
  return { intro, exercises: sections };
}

function writtenActivity(assignment: TeacherAssignment) {
  // Workbooks saved before timestamps still have their original page and drafts.
  if (assignment.writtenAt !== undefined) return assignment.writtenAt;
  if (assignment.writtenStep !== undefined || Object.keys(assignment.writtenPages ?? {}).length)
    return assignment.createdAt;
  return undefined;
}

export function recentHomework(
  assignments: Record<string, TeacherAssignment> | undefined,
  history: [string, TutorLesson][],
) {
  let recent: { id: string; at: number; written: boolean } | undefined;
  // The lesson list on the tutor page is ordered from newest to oldest.
  const voice = history.find(
    ([, lesson]) =>
      lesson.assignmentId &&
      assignments?.[lesson.assignmentId]?.done === false &&
      hasTutorNotes(lesson),
  )?.[1];
  if (voice?.assignmentId) recent = { id: voice.assignmentId, at: voice.startedAt, written: false };
  for (const [id, assignment] of Object.entries(assignments ?? {})) {
    const at = writtenActivity(assignment);
    if (!assignment.done && at !== undefined && (!recent || at > recent.at))
      recent = { id, at, written: true };
  }
  return recent;
}

export function assignmentForDiscussion(
  assignment: TeacherAssignment,
  step?: number,
): z.infer<typeof discussionMaterial> {
  const material = {
    title: assignment.title,
    text: assignment.text,
    ...(assignment.sourceText && { sourceText: assignment.sourceText }),
  };
  const video = assignment.video;
  if (!video) return material;
  const evidence = video.exercises.flatMap((task, i) =>
    step === undefined || i === step ? [i + 1 + ". " + task.evidence] : [],
  );
  const index = step ?? assignment.writtenStep ?? 0;
  const review = video.review;
  const feedback = review?.feedback[index];
  if (feedback && review?.answers[index] === assignment.writtenPages?.[index]?.draft.trim())
    evidence.push(
      `Проверка упражнения ${index + 1}: ${feedback.points}/2. ${feedback.explanation} ${feedback.suggestion}`,
    );
  return { ...material, videoNotes: evidence.join("\n") };
}

export function assignmentForCall(
  assignment: TeacherAssignment,
  lastVoiceAt?: number,
  checkpoint?: string,
): CallAssignment {
  const material = assignmentForDiscussion(assignment);
  const at = writtenActivity(assignment);
  if (at === undefined || (lastVoiceAt !== undefined && lastVoiceAt >= at))
    return { ...material, ...(checkpoint && { resumeFrom: checkpoint }) };
  const { exercises } = worksheet(material.text);
  const step = Math.min(assignment.writtenStep ?? 0, exercises.length - 1);
  const page = assignment.writtenPages?.[step];
  return {
    ...material,
    workbook: {
      position: step + 1,
      openingWords: exercises[step]!.trim().slice(0, 240),
      ...(page?.draft.trim() && { draft: page.draft.trim() }),
      ...(page?.exchanges.length && { lastExchange: page.exchanges.at(-1) }),
    },
  };
}
