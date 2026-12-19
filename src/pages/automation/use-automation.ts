import { useCallback, useEffect, useState } from "react";

import { api, toBackendError, type AgentTask, type AgentTrigger } from "@/lib/api";

export function useAutomation() {
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [triggers, setTriggers] = useState<AgentTrigger[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ tasks: string | null; triggers: string | null }>({ tasks: null, triggers: null });

  const loadTasks = useCallback(() => {
    api.tasks().then(
      (list) => {
        setTasks(list);
        setFailed((f) => (f.tasks ? { ...f, tasks: null } : f));
      },
      (err) => setFailed((f) => ({ ...f, tasks: toBackendError(err).message })),
    );
  }, []);

  const loadTriggers = useCallback(() => {
    api.triggers().then(
      (list) => {
        setTriggers(list);
        setFailed((f) => (f.triggers ? { ...f, triggers: null } : f));
      },
      (err) => setFailed((f) => ({ ...f, triggers: toBackendError(err).message })),
    );
  }, []);

  useEffect(() => {
    loadTasks();
    loadTriggers();
    const timer = window.setInterval(loadTriggers, 30_000);
    let cancelled = false;
    const offs: (() => void)[] = [];
    for (const subscribe of [() => api.onTasksChanged(loadTasks), () => api.onTriggersChanged(loadTriggers)]) {
      subscribe()
        .then((fn) => (cancelled ? fn() : offs.push(fn)))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      offs.forEach((fn) => fn());
    };
  }, [loadTasks, loadTriggers]);

  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
      return true;
    } catch (err) {
      setError(toBackendError(err).message);
      return false;
    }
  }, []);

  return { tasks, triggers, failed, error, setError, act, loadTasks, loadTriggers };
}
