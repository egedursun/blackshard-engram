import { useEffect, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from "react";

import { api, toBackendError } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { t } from "@/i18n";
import { CATEGORY_BY_KEY } from "@/lib/writings";
import { MAX_FILE_BYTES, suggestCategory, titleFromFile, type Form, type Source } from "@/components/writing-editor/form";

export interface PendingImport {
  text: string;
  source: Source;
}

interface ImportState {
  importing: string | null;
  result: PendingImport | null;
  error: string | null;
}

const IDLE: ImportState = { importing: null, result: null, error: null };
let imports = new Map<string, ImportState>();
const listeners = new Set<() => void>();

function read(key: string): ImportState {
  return imports.get(key) ?? IDLE;
}

function update(key: string, change: Partial<ImportState>) {
  const next = { ...read(key), ...change };
  imports = new Map(imports);
  if (next.importing === null && next.result === null && next.error === null) imports.delete(key);
  else imports.set(key, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFileImport({
  storageKey,
  formRef,
  setForm,
  onError,
  onNotice,
}: {
  storageKey: string;
  formRef: RefObject<Form>;
  setForm: Dispatch<SetStateAction<Form>>;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const state = useSyncExternalStore(subscribe, () => read(storageKey));

  function apply({ text, source }: PendingImport, mode: "replace" | "append") {
    const suggested = formRef.current.category === null ? suggestCategory(source) : null;
    setForm((prev) => ({
      ...prev,
      body: mode === "append" && prev.body.trim() ? `${prev.body.replace(/\s+$/, "")}\n\n${text}` : text,
      source: mode === "append" && prev.source ? prev.source : source,
      title: prev.title.trim() ? prev.title : titleFromFile(source),
      category: prev.category ?? suggestCategory(source),
    }));
    update(storageKey, { result: null });
    const label = suggested ? CATEGORY_BY_KEY.get(suggested)?.label : undefined;
    onNotice(`${t.writings.editor.imported(source.name, formatInteger(text.length))}${label ? t.writings.editor.categorySuggested(label) : ""}`);
  }

  useEffect(() => {
    if (state.error !== null) {
      onError(state.error);
      update(storageKey, { error: null });
    } else if (state.result !== null && !formRef.current.body.trim()) {
      apply(state.result, "replace");
    }
  });

  async function importFile(file: File) {
    const key = storageKey;
    if (read(key).importing !== null) return;
    onError(null);
    onNotice(null);
    if (file.size > MAX_FILE_BYTES) {
      onError(t.writings.editor.fileTooLarge);
      return;
    }
    update(key, { importing: file.name, result: null, error: null });
    try {
      const result = await api.extractFile(file);
      update(key, { importing: null, result: { text: result.text, source: { name: result.fileName, kind: result.kind, format: result.format } } });
    } catch (err) {
      update(key, { importing: null, error: toBackendError(err).message });
    }
  }

  const pending = state.result !== null && formRef.current.body.trim() ? state.result : null;
  const setPending = (next: PendingImport | null) => update(storageKey, { result: next });

  return { importing: state.importing, pending, setPending, apply, importFile };
}
