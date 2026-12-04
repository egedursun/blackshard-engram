import { useState, type Dispatch, type RefObject, type SetStateAction } from "react";

import { api, toBackendError } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { t } from "@/i18n";
import { CATEGORY_BY_KEY } from "@/lib/writings";
import { MAX_FILE_BYTES, suggestCategory, titleFromFile, type Form, type Source } from "@/components/writing-editor/form";

export interface PendingImport {
  text: string;
  source: Source;
}

export function useFileImport({
  formRef,
  setForm,
  onError,
  onNotice,
}: {
  formRef: RefObject<Form>;
  setForm: Dispatch<SetStateAction<Form>>;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [importing, setImporting] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);

  function apply({ text, source }: PendingImport, mode: "replace" | "append") {
    const suggested = formRef.current.category === null ? suggestCategory(source) : null;
    setForm((prev) => ({
      ...prev,
      body: mode === "append" && prev.body.trim() ? `${prev.body.replace(/\s+$/, "")}\n\n${text}` : text,
      source: mode === "append" && prev.source ? prev.source : source,
      title: prev.title.trim() ? prev.title : titleFromFile(source),
      category: prev.category ?? suggestCategory(source),
    }));
    const label = suggested ? CATEGORY_BY_KEY.get(suggested)?.label : undefined;
    onNotice(`${t.writings.editor.imported(source.name, formatInteger(text.length))}${label ? t.writings.editor.categorySuggested(label) : ""}`);
  }

  async function importFile(file: File) {
    if (importing !== null) return;
    onError(null);
    onNotice(null);
    if (file.size > MAX_FILE_BYTES) {
      onError(t.writings.editor.fileTooLarge);
      return;
    }
    setImporting(file.name);
    try {
      const result = await api.extractFile(file);
      const next = { text: result.text, source: { name: result.fileName, kind: result.kind, format: result.format } };
      if (formRef.current.body.trim()) setPending(next);
      else apply(next, "replace");
    } catch (err) {
      onError(toBackendError(err).message);
    } finally {
      setImporting(null);
    }
  }

  return { importing, pending, setPending, apply, importFile };
}
