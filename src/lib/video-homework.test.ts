import { expect, it } from "vitest";
import { createBackup, parseBackup } from "./backup";
import { createInitialState } from "./store";
import { mergeAppStates } from "./sync-merge";
import { assignmentForCall, assignmentForDiscussion, worksheet } from "./tutor-written";
import {
  appendVideoCompletionChunk,
  generatedVideoLesson,
  sameVideoAnswers,
  videoAttachment,
  videoFeedback,
  videoHomework,
  videoKinds,
  videoSourceUrl,
  videoWorksheet,
} from "./video-homework";

const exercises = videoKinds.map((kind) => ({
  kind,
  prompt: "Try the " + kind + " task",
  evidence: "elephants have long trunks",
  criteria: "Give one relevant example",
}));
const lesson = { title: "At the zoo", summary: "1. A visitor describes the elephants.", exercises };
const feedback = videoKinds.map((kind) => ({
  kind,
  points: 1,
  explanation: "You named the animal.",
  suggestion: "Describe its trunk.",
}));
const answers = videoKinds.map((kind) => "Answer for " + kind);
const id = "8fc2381e-4b3a-44e3-89e0-772fc313d8b0";
it("assembles complete streamed model output from ordered text chunks", () => {
  const chunks = [
    { choices: [{ delta: { content: '{"title":' } }] },
    { choices: [{ delta: { content: '"At the zoo",' } }] },
    { choices: [{ delta: { content: null } }] },
    { choices: [{ delta: { content: '"summary":"A visit"}' } }] },
  ];
  expect(chunks.reduce(appendVideoCompletionChunk, "")).toBe(
    '{"title":"At the zoo","summary":"A visit"}',
  );
});

it("only attaches recognized media and retains other HTTPS sources for caption-based lessons", () => {
  const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
  for (const link of [
    url + "&list=demo",
    "https://youtu.be/jNQXAC9IVRw?t=4",
    "https://m.youtube.com/shorts/jNQXAC9IVRw",
  ])
    expect(videoAttachment(link)).toBe(url);
  for (const link of [
    "not a URL",
    "https://youtube.com.evil.test/watch?v=jNQXAC9IVRw",
    "https://www.youtube.com/watch?v=broken",
    "https://example.org/private",
    "https://upload.wikimedia.org/clip.html",
  ])
    expect(videoAttachment(link)).toBeUndefined();
  for (const link of [
    "javascript:alert(1)",
    "http://example.org/x",
    "https://someone:password@example.com/x",
  ])
    expect(videoSourceUrl.safeParse(link).success).toBe(false);
  expect(videoSourceUrl.safeParse("https://vimeo.com/1234").success).toBe(true);
});
it("requires five distinct exercises and five complete, correctly ordered grades", () => {
  expect(
    generatedVideoLesson.parse({ ...lesson, exercises: [...exercises].reverse() }).exercises,
  ).toEqual(exercises);
  expect(
    generatedVideoLesson.safeParse({ ...lesson, exercises: exercises.map(() => exercises[0]) })
      .success,
  ).toBe(false);
  expect(videoFeedback.parse([...feedback].reverse())).toEqual(feedback);
  expect(videoFeedback.safeParse(feedback.slice(1)).success).toBe(false);
  expect(videoFeedback.safeParse(feedback.map((f) => ({ ...f, points: 3 }))).success).toBe(false);
});
it("restores answers and grades in account progress and gives Mira the selected exercise and current feedback", () => {
  const video = videoHomework.parse({
    ...lesson,
    url: "https://youtu.be/jNQXAC9IVRw",
    level: "A2",
    source: "video",
    review: { feedback, answers },
  });
  const text = videoWorksheet(video);
  expect(worksheet(text).exercises).toHaveLength(5);
  const item = {
    title: video.title,
    text,
    video,
    createdAt: 1,
    done: false,
    writtenAt: 2,
    writtenStep: 3,
    writtenPages: { 3: { draft: answers[3]!, exchanges: [] } },
  };
  const baseline = createInitialState();
  const local = { ...baseline, teacherAssignments: { [id]: item } };
  const restored = parseBackup(createBackup(local)).state;
  expect(restored.teacherAssignments?.[id]).toEqual(item);
  expect(mergeAppStates(baseline, restored, baseline).state?.teacherAssignments?.[id]).toEqual(
    item,
  );
  expect(assignmentForCall(item).workbook).toMatchObject({ position: 4, draft: answers[3] });
  expect(assignmentForDiscussion(item, 3).videoNotes).toContain("1/2");
  const changed = { ...item, writtenPages: { 3: { draft: "New answer", exchanges: [] } } };
  expect(assignmentForDiscussion(changed, 3).videoNotes).not.toContain("1/2");
  expect(sameVideoAnswers(answers, [...answers.slice(0, 4), "new"])).toBe(false);
});
