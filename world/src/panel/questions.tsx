import { useCallback } from "react";

import type { QuestionAnswer } from "../protocol";
import { QuestionBar } from "../ui/chat/question-bar";
import { ApiError } from "./client";
import { nameOf } from "./engram";
import { useController, usePanel } from "./hooks";
import { say, t } from "./strings";

export function Questions() {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const questions = usePanel((p) => p.state.questions);
  const selected = usePanel((p) => p.state.selected);
  const name = usePanel((p) => nameOf(p) || p.tr("agent"));
  const here = questions.filter((q) => q.conversation_id == null || q.conversation_id === selected);
  const onAnswer = useCallback(
    async (id: string, answer: QuestionAnswer) => {
      try {
        await c.api.answer(id, answer);
        return null;
      } catch (e) {
        return e instanceof ApiError && e.text ? say(lang, e.text) : t(lang, "somethingWrong");
      }
    },
    [c, lang],
  );
  const first = here[0];
  if (!first) return null;
  return <QuestionBar question={{ id: first.question_id, questions: first.questions }} waiting={here.length} name={name} onAnswer={onAnswer} />;
}
