import { z } from "zod";
import { tutorLevels, writtenMessageLimit } from "./tutor-settings";

export const videoKinds = ["gist", "detail", "vocabulary", "retelling", "discussion"] as const;
export const videoLabels = {
  gist: "Основная мысль",
  detail: "Детали",
  vocabulary: "Лексика в контексте",
  retelling: "Пересказ",
  discussion: "Своё мнение",
};
export const videoLevels = z.enum(tutorLevels);
const kind = z.enum(videoKinds);
const line = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .transform((s) => s.replace(/\s+/g, " "));
const exercise = z.object({ kind, prompt: line(550), evidence: line(500), criteria: line(550) });
const feedback = z.object({
  kind,
  points: z.number().int().min(0).max(2),
  explanation: line(700),
  suggestion: line(700),
});

function inLessonOrder<T extends { kind: (typeof videoKinds)[number] }>(
  items: T[],
  ctx: z.RefinementCtx,
) {
  if (new Set(items.map((item) => item.kind)).size !== videoKinds.length) {
    ctx.addIssue({ code: "custom", message: "Нужен один результат для каждого упражнения." });
    return z.NEVER;
  }
  return [...items].sort((a, b) => videoKinds.indexOf(a.kind) - videoKinds.indexOf(b.kind));
}

export const generatedVideoLesson = z.object({
  title: line(120),
  summary: line(1400),
  exercises: z.array(exercise).length(videoKinds.length).transform(inLessonOrder),
});
export const videoFeedback = z.array(feedback).length(videoKinds.length).transform(inLessonOrder);

export function appendVideoCompletionChunk(
  content: string,
  chunk: { choices: readonly { delta: { content?: string | null } }[] },
) {
  return content + chunk.choices.map((choice) => choice.delta.content ?? "").join("");
}

const answers = z
  .array(z.string().trim().min(1).max(writtenMessageLimit))
  .length(videoKinds.length);
export const videoSourceUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.port;
    } catch {
      return false;
    }
  }, "Вставьте полную HTTPS-ссылку на видео.");
export const videoSourceLimit = 24000;
export const videoInput = z.object({
  userId: z.string().uuid(),
  level: videoLevels,
  url: videoSourceUrl,
  notes: z.string().trim().max(videoSourceLimit),
});
export const videoGradeInput = z.object({
  userId: z.string().uuid(),
  level: videoLevels,
  lesson: generatedVideoLesson,
  answers,
});
export const videoHomework = generatedVideoLesson.extend({
  url: videoSourceUrl,
  level: videoLevels,
  source: z.enum(["video", "notes"]),
  review: z.object({ answers, feedback: videoFeedback }).optional(),
});
export type VideoHomework = z.infer<typeof videoHomework>;
export type VideoLevel = z.infer<typeof videoLevels>;

// Only pass known public media hosts to the model. Other sites can supply captions or a summary.
export function videoAttachment(value: string): string | undefined {
  if (!videoSourceUrl.safeParse(value).success) return;
  const url = new URL(value);
  const parts = url.pathname.split("/");
  let id: string | null | undefined;
  if (url.hostname === "youtu.be" && parts.length === 2) id = parts[1];
  if (
    ["www.youtube.com", "youtube.com", "m.youtube.com", "www.youtube-nocookie.com"].includes(
      url.hostname,
    )
  ) {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (parts.length === 3 && ["shorts", "embed", "live"].includes(parts[1]!)) id = parts[2];
  }
  if (id && /^[\w-]{11}$/.test(id)) return "https://www.youtube.com/watch?v=" + id;
  if (
    ["upload.wikimedia.org", "videos.pexels.com", "interactive-examples.mdn.mozilla.net"].includes(
      url.hostname,
    ) &&
    /\.(mp4|webm)$/i.test(url.pathname)
  )
    return url.origin + url.pathname;
  return undefined;
}

export function videoWorksheet(video: z.infer<typeof generatedVideoLesson>): string {
  return [
    `Видео «${video.title}». ${video.summary}`,
    ...video.exercises.map((item, i) => i + 1 + ". " + item.prompt),
  ].join("\n");
}

export function sameVideoAnswers(saved: readonly string[], current: readonly string[]) {
  return (
    saved.length === current.length &&
    saved.every((answer, i) => answer.trim() === current[i]?.trim())
  );
}
