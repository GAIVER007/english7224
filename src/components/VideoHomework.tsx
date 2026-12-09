import { useEffect, useRef, useState } from "react";
import { SpeakingRecorder } from "./SpeakingRecorder";
import { transcribeTutorMessage } from "@/lib/tutor-audio.functions";
import { Link } from "@tanstack/react-router";
import { ownsLocalProgress } from "@/lib/cloud-sync";
import { useAppState } from "@/lib/store";
import { writtenMessageLimit, tutorLevels, type TeacherAssignment } from "@/lib/tutor";
import { checkVideoHomework, makeVideoHomework } from "@/lib/video-homework.functions";
import {
  sameVideoAnswers,
  videoAttachment,
  videoKinds,
  videoLabels,
  videoSourceLimit,
  videoSourceUrl,
  type VideoHomework,
  type VideoLevel,
} from "@/lib/video-homework";

function useVideoRequest() {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  return {
    busy,
    start() {
      if (active.current) return;
      active.current = new AbortController();
      setBusy(true);
      return active.current;
    },
    finish(task: AbortController) {
      if (active.current === task && !task.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    },
  };
}

export function VideoHomeworkForm({
  userId,
  online,
  level,
  onSave,
  onCancel,
}: {
  userId: string | undefined;
  online: boolean;
  level: VideoLevel;
  onSave: (video: VideoHomework) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedLevel, setLevel] = useState(level);
  const [notice, setNotice] = useState("");
  const request = useVideoRequest();
  async function generate() {
    if (!userId || !online) return;
    const parsed = videoSourceUrl.safeParse(url);
    if (!parsed.success) {
      setNotice("Вставьте полную ссылку, которая начинается с https://.");
      return;
    }
    if (!videoAttachment(parsed.data) && !notes.trim()) {
      setNotice("Для этой ссылки добавьте субтитры или краткий пересказ.");
      return;
    }
    if (!ownsLocalProgress(userId)) {
      setNotice("Проверьте синхронизацию на странице аккаунта.");
      return;
    }
    const task = request.start();
    if (!task) return;
    setNotice("");
    try {
      const result = await makeVideoHomework({
        data: { userId, url: parsed.data, notes, level: selectedLevel },
        signal: task.signal,
      });
      if (task.signal.aborted) return;
      if (!ownsLocalProgress(userId)) {
        setNotice("Аккаунт изменился. Откройте задание снова.");
        return;
      }
      if (result.video) onSave(result.video);
      else setNotice(result.error);
    } catch {
      if (!task.signal.aborted)
        setNotice("Не удалось связаться с Mira. Проверьте вход и соединение, затем повторите.");
    } finally {
      request.finish(task);
    }
  }
  return (
    <form
      className="space-y-3 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void generate();
      }}
    >
      <h3 className="text-lg font-semibold">Домашнее задание по видео</h3>
      {userId ? (
        <fieldset className="space-y-3" disabled={request.busy}>
          <label className="block font-medium">
            Ссылка на видео
            <input
              type="url"
              required
              className="mt-1 block w-full rounded-lg border p-2"
              placeholder="https://www.youtube.com/watch?v=…"
              value={url}
              maxLength={2048}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <label className="block font-medium">
            Субтитры или краткий пересказ
            <span className="block text-sm font-normal text-muted-foreground">
              Для публичного видео на YouTube достаточно ссылки. Для других сайтов или закрытого
              ролика вставьте текст с деталями.
            </span>
            <textarea
              rows={4}
              maxLength={videoSourceLimit}
              className="mt-1 block w-full rounded-lg border p-2"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <label className="block">
            Уровень видеоурока
            <select
              className="ml-2 rounded-lg border p-2"
              value={selectedLevel}
              onChange={(e) => setLevel(tutorLevels[e.target.selectedIndex]!)}
            >
              {tutorLevels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <button className="btn-primary" disabled={!online || !url.trim()} type="submit">
            Создать домашнее задание
          </button>
        </fieldset>
      ) : (
        <Link
          className="btn-primary"
          to="/account"
          search={{ tutor: { topic: "Свободный разговор", level, mode: "video" } }}
        >
          Войти для создания видеоурока
        </Link>
      )}
      {!online && <p role="status">Для создания задания нужен интернет.</p>}
      {request.busy && <p role="status">Mira разбирает материал и готовит пять упражнений…</p>}
      {notice && <p role="alert">{notice}</p>}
      <button className="btn-ghost" type="button" onClick={onCancel}>
        Отменить
      </button>
    </form>
  );
}

function responses(item: TeacherAssignment) {
  return videoKinds.map((_, i) => item.writtenPages?.[i]?.draft ?? "");
}

function SpokenVideoAnswer({
  userId,
  onUse,
  onCancel,
}: {
  userId: string;
  onUse: (text: string) => void;
  onCancel: () => void;
}) {
  const request = useVideoRequest();
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  async function transcribe(recording: Blob) {
    if (!ownsLocalProgress(userId)) {
      setError("Проверьте синхронизацию на странице аккаунта.");
      return false;
    }
    const task = request.start();
    if (!task) return false;
    setError("");
    try {
      const form = new FormData();
      form.set("audio", recording, "answer");
      form.set("userId", userId);
      const result = await transcribeTutorMessage({ data: form, signal: task.signal });
      if (task.signal.aborted) return false;
      if (!result.text) {
        setError(result.error ?? "В записи не удалось разобрать речь.");
        return false;
      }
      setTranscript(result.text);
      return true;
    } catch {
      if (!task.signal.aborted)
        setError("Не удалось распознать запись. Можно повторить отправку или ввести ответ.");
      return false;
    } finally {
      request.finish(task);
    }
  }
  return (
    <div className="space-y-2">
      {transcript ? (
        <>
          <p>{transcript}</p>
          <button className="btn-primary" type="button" onClick={() => onUse(transcript)}>
            Использовать расшифровку как ответ
          </button>
        </>
      ) : (
        <SpeakingRecorder onSend={transcribe} busy={request.busy} transcriptionOnly />
      )}
      {request.busy && <p role="status">Распознаём запись…</p>}
      {error && <p role="alert">{error}</p>}
      <button className="btn-ghost" type="button" onClick={onCancel}>
        Закрыть запись
      </button>
    </div>
  );
}

export function VideoWorksheet({
  assignmentId,
  item,
  video,
  userId,
  online,
}: {
  assignmentId: string;
  item: TeacherAssignment;
  video: VideoHomework;
  userId: string | undefined;
  online: boolean;
}) {
  const { update, storageError } = useAppState();
  const request = useVideoRequest();
  const [notice, setNotice] = useState("");
  const [recordingStep, setRecordingStep] = useState<number>();
  const answers = responses(item);
  const currentReview =
    video.review && sameVideoAnswers(video.review.answers, answers) ? video.review : undefined;
  function edit(index: number, draft: string) {
    if (userId && !ownsLocalProgress(userId)) {
      setNotice("Проверьте синхронизацию на странице аккаунта.");
      return;
    }
    update((state) => {
      const current = state.teacherAssignments?.[assignmentId];
      if (!current?.video) return state;
      const page = current.writtenPages?.[index];
      return {
        ...state,
        teacherAssignments: {
          ...state.teacherAssignments,
          [assignmentId]: {
            ...current,
            writtenAt: Date.now(),
            writtenStep: index,
            writtenPages: {
              ...current.writtenPages,
              [index]: { draft, exchanges: page?.exchanges ?? [] },
            },
          },
        },
      };
    });
  }
  async function grade() {
    if (!userId || !online || answers.some((a) => !a.trim())) return;
    if (!ownsLocalProgress(userId)) {
      setNotice("Проверьте синхронизацию на странице аккаунта.");
      return;
    }
    const task = request.start();
    if (!task) return;
    setNotice("");
    try {
      const { title, summary, exercises, level } = video;
      const result = await checkVideoHomework({
        data: { userId, level, lesson: { title, summary, exercises }, answers },
        signal: task.signal,
      });
      if (task.signal.aborted) return;
      if (!ownsLocalProgress(userId)) {
        setNotice("Аккаунт изменился. Откройте задание снова.");
        return;
      }
      if (!result.feedback) {
        setNotice(result.error);
        return;
      }
      const review = { answers: answers.map((a) => a.trim()), feedback: result.feedback };
      update((state) => {
        const current = state.teacherAssignments?.[assignmentId];
        if (!current?.video || !sameVideoAnswers(answers, responses(current))) return state;
        return {
          ...state,
          teacherAssignments: {
            ...state.teacherAssignments,
            [assignmentId]: {
              ...current,
              writtenAt: Date.now(),
              video: { ...current.video, review },
            },
          },
        };
      });
    } catch {
      if (!task.signal.aborted) setNotice("Не удалось получить проверку. Попробуйте ещё раз.");
    } finally {
      request.finish(task);
    }
  }
  return (
    <section className="space-y-4" aria-label="Тетрадь по видео">
      <div>
        <h3 className="text-xl font-semibold">{video.title}</h3>
        <a className="underline" href={video.url} target="_blank" rel="noreferrer">
          Открыть исходное видео
        </a>
        <span className="ml-2 text-sm text-muted-foreground">
          {video.level} ·{" "}
          {video.source === "video" ? "По видео" : "По вашим субтитрам или пересказу"}
        </span>
      </div>
      <details>
        <summary className="cursor-pointer">Краткое содержание</summary>
        <p className="mt-2">{video.summary}</p>
      </details>
      {currentReview && (
        <p role="status" className="font-semibold">
          Результат проверки — {currentReview.feedback.reduce((sum, f) => sum + f.points, 0)} из 10
        </p>
      )}
      {video.review && !currentReview && (
        <p role="status">Ответы изменились. Отправьте их на проверку ещё раз.</p>
      )}
      <fieldset disabled={request.busy} className="space-y-4">
        {video.exercises.map((exercise, i) => {
          const result = currentReview?.feedback[i];
          return (
            <div key={exercise.kind} className="space-y-2 rounded-xl border p-3">
              <label className="block">
                <strong>
                  {i + 1}. {videoLabels[exercise.kind]}
                </strong>
                <span className="block">{exercise.prompt}</span>
                <textarea
                  className="mt-2 block w-full rounded-lg border p-2"
                  rows={2}
                  maxLength={writtenMessageLimit}
                  value={answers[i]}
                  onChange={(e) => edit(i, e.target.value)}
                />
              </label>
              {userId &&
                online &&
                (exercise.kind === "retelling" || exercise.kind === "discussion") &&
                (recordingStep === i ? (
                  <SpokenVideoAnswer
                    userId={userId}
                    onUse={(text) => {
                      edit(i, text);
                      setRecordingStep(undefined);
                    }}
                    onCancel={() => setRecordingStep(undefined)}
                  />
                ) : (
                  <button className="btn-ghost" type="button" onClick={() => setRecordingStep(i)}>
                    Записать {exercise.kind === "retelling" ? "пересказ" : "своё мнение"}
                  </button>
                ))}
              {result && (
                <div className="border-l-2 border-primary pl-3">
                  <strong>{result.points} из 2</strong>
                  <p>{result.explanation}</p>
                  <p>{result.suggestion}</p>
                  <p className="text-sm text-muted-foreground">
                    Опора в материале: {exercise.evidence}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      <p className="text-sm text-muted-foreground">
        Ответов {answers.filter((a) => a.trim()).length} из {video.exercises.length}. Для устной
        практики откройте разбор с Mira.
      </p>
      {userId ? (
        <button
          type="button"
          className="btn-primary"
          onClick={() => void grade()}
          disabled={
            !online ||
            recordingStep !== undefined ||
            request.busy ||
            !!currentReview ||
            answers.some((a) => !a.trim())
          }
        >
          Проверить все ответы
        </button>
      ) : (
        <Link
          className="btn-ghost"
          to="/account"
          search={{ tutor: { assignmentId, level: video.level, topic: "Свободный разговор" } }}
        >
          Войти для проверки
        </Link>
      )}
      {!online && <p>Ответы можно заполнить офлайн. Проверка будет доступна с интернетом.</p>}
      {request.busy && <p role="status">Mira проверяет пять ответов…</p>}
      {(notice || storageError) && (
        <p role="alert">{notice || "Не удалось сохранить изменения на устройстве."}</p>
      )}
    </section>
  );
}
