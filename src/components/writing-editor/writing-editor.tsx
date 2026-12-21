import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { api, toBackendError, type PersonRecord, type Photo, type WritingDto } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { t } from "@/i18n";
import { prefs } from "@/lib/utils";
import { CATEGORY_BY_KEY } from "@/lib/writings";
import { AttachmentsSection } from "@/components/attachments-section";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { BodyField } from "@/components/writing-editor/body-field";
import { CategoryPicker } from "@/components/writing-editor/category-picker";
import { ConfirmDialog, ImportChoiceDialog } from "@/components/writing-editor/editor-dialogs";
import { countWords, draftKey, formFromWriting, isBlank, isValidLink, parseDraft, recipientsMatter, sameForm, sameRecipients, shownStyle, styleChanged, toInput, type Form } from "@/components/writing-editor/form";
import { RecipientsField } from "@/components/writing-editor/recipients-field";
import { StyleRouteField } from "@/components/writing-editor/style-route-field";
import { LinksField } from "@/components/writing-editor/links-field";
import { useFileImport } from "@/components/writing-editor/use-file-import";
import { WrittenOnField } from "@/components/writing-editor/written-on-field";
import { useMedia } from "@/lib/media-context";
import { SpecterVisibility } from "@/components/specter-visibility";
import { SaveBar } from "@/components/ui/save-bar";

const DRAFT_DELAY_MS = 400;

interface Props {
  dock?: HTMLElement | null;
  profileId: string;
  writingId: string;
  writing: WritingDto | undefined;
  birthDate: string | null;
  photos: Photo[];
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
  onSaved: (writing: WritingDto) => void;
  onRemoved: (id: string) => void;
  onDraftChange: (writingId: string, hasDraft: boolean) => void;
}

export function WritingEditor({
  profileId,
  writingId,
  writing,
  birthDate,
  photos,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
  onSaved,
  onRemoved,
  onDraftChange,
  dock = null,
}: Props) {
  const isNew = writing === undefined;
  const storageKey = draftKey(profileId, writingId);
  const saved = useMemo(() => formFromWriting(writing), [writing]);
  const [initialDraft] = useState(() => parseDraft(prefs.get(storageKey)));
  const [form, setForm] = useState<Form>(() => initialDraft ?? saved);
  const [saving, setSaving] = useState(false);
  const mediaStore = useMedia();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const formRef = useRef(form);
  const busy = useRef(false);
  const unsavedDraft = useRef<Form | null>(null);
  formRef.current = form;

  const fileImport = useFileImport({ storageKey, formRef, setForm, onError: setError, onNotice: setNotice });
  const [savedRecipients, setSavedRecipients] = useState<PersonRecord[] | null>(isNew ? [] : null);
  const [recipientsError, setRecipientsError] = useState<string | null>(null);
  const writingKey = writing?.id ?? null;
  const loadRecipients = useCallback(() => {
    if (!writingKey) return () => undefined;
    let live = true;
    setRecipientsError(null);
    api.writingRecipients(writingKey).then(
      (list) => live && setSavedRecipients(list),
      (err) => live && setRecipientsError(toBackendError(err).message),
    );
    return () => {
      live = false;
    };
  }, [writingKey]);
  const route = shownStyle(form, writing);
  const routeOwner = form.style !== null ? form.style.channel !== null || form.style.target !== null : writing?.styleBy === "owner";
  const showRecipients = recipientsMatter(form.category, form.category === "diger" ? route.target : null);
  const needRecipients = showRecipients && savedRecipients === null;
  useEffect(() => (needRecipients ? loadRecipients() : undefined), [needRecipients, loadRecipients]);
  const recipients = form.recipients ?? savedRecipients ?? [];
  const recipientsDirty = showRecipients && form.recipients !== null && (savedRecipients === null || !sameRecipients(form.recipients, savedRecipients));
  const routeDirty = styleChanged(form, writing);
  const dirty = !sameForm(form, saved) || recipientsDirty || routeDirty;
  const keepDraft = dirty && !(isNew && isBlank(form));

  useEffect(() => {
    onDraftChange(writingId, keepDraft);
  }, [keepDraft, writingId, onDraftChange]);

  useEffect(() => {
    if (!keepDraft) {
      unsavedDraft.current = null;
      prefs.remove(storageKey);
      return;
    }
    unsavedDraft.current = form;
    const timer = window.setTimeout(() => {
      prefs.set(storageKey, JSON.stringify(form));
      unsavedDraft.current = null;
    }, DRAFT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [form, keepDraft, storageKey]);

  useEffect(() => {
    const flush = () => {
      if (unsavedDraft.current) prefs.set(storageKey, JSON.stringify(unsavedDraft.current));
      unsavedDraft.current = null;
    };
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [storageKey]);

  function update<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function forgetDraft() {
    unsavedDraft.current = null;
    prefs.remove(storageKey);
    onDraftChange(writingId, false);
  }

  const dateIncomplete = (form.dateMode === "year" && !form.year) || (form.dateMode === "date" && !form.date);
  const invalidLinks = form.links.some((l) => !isValidLink(l));
  const canSave = dirty && form.category !== null && form.body.trim().length > 0 && !dateIncomplete && !invalidLinks && !saving && fileImport.importing === null;

  async function save() {
    const current = formRef.current;
    if (!canSave || busy.current || current.category === null) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const input = toInput({ ...current, category: current.category });
      let result = isNew ? await api.createWriting(input) : await api.updateWriting(writing.id, input);
      try {
        if (styleChanged(current, writing) && current.style) result = await api.setWritingStyle(result.id, current.style.channel, current.style.target);
        const target = current.category === "diger" ? shownStyle(current, result).target : null;
        if (current.recipients !== null && recipientsMatter(current.category, target) && !(savedRecipients && sameRecipients(current.recipients, savedRecipients))) {
          setSavedRecipients(await api.setWritingRecipients(result.id, current.recipients.map((p) => p.id)));
        }
      } catch (err) {
        if (!isNew) {
          onSaved(result);
          throw err;
        }
        forgetDraft();
        prefs.set(draftKey(profileId, result.id), JSON.stringify({ ...formFromWriting(result), recipients: current.recipients, style: current.style }));
        onSaved(result);
        return;
      }
      forgetDraft();
      setForm(formFromWriting(result));
      onSaved(result);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function remove() {
    if (!writing || busy.current) return;
    busy.current = true;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteWriting(writing.id);
      forgetDraft();
      photos.forEach((p) => onPhotoRemoved(p.id));
      mediaStore.removeOwner("writing", writing.id);
      onRemoved(writing.id);
    } catch (err) {
      setError(toBackendError(err).message);
      setDeleting(false);
    } finally {
      busy.current = false;
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  }

  const category = form.category ? CATEGORY_BY_KEY.get(form.category) : undefined;
  const missing = [
    form.category === null ? t.writings.editor.missing.category : null,
    form.body.trim() ? null : t.writings.editor.missing.text,
    dateIncomplete ? (form.dateMode === "year" ? t.writings.editor.missing.year : t.writings.editor.missing.date) : null,
    invalidLinks ? t.writings.editor.missing.link : null,
  ].filter(Boolean);

  return (
    <div className="space-y-7" onKeyDown={onKeyDown}>
      <header className="space-y-2 pt-2">
        <Text variant="caption">
          {isNew
            ? t.writings.page.newEyebrow
            : `${t.writings.editor.added(formatDateTime(writing.createdAt))}${writing.updatedAt !== writing.createdAt ? ` · ${t.writings.editor.edited(formatDateTime(writing.updatedAt))}` : ""}`}
        </Text>
        <Text as="h2" variant="question" className="line-clamp-2 break-words">
          {form.title.trim() || (isNew ? t.writings.page.newWriting : (category?.label ?? t.writings.writing))}
        </Text>
      </header>

      {initialDraft !== null && dirty && <Alert tone="info">{t.writings.editor.draftRestored}</Alert>}
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert tone="info" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <CategoryPicker value={form.category} onChange={(c) => update("category", c)} />

      <section className="grid gap-4 md:grid-cols-2">
        <label className="space-y-1.5">
          <span className="block text-[12.5px] font-medium text-muted-foreground">{t.writings.editor.titleLabel}</span>
          <Input value={form.title} maxLength={300} onChange={(e) => update("title", e.target.value)} placeholder={t.writings.editor.titlePlaceholder} />
        </label>
        <label className="space-y-1.5">
          <span className="block text-[12.5px] font-medium text-muted-foreground">{t.writings.editor.platformLabel}</span>
          <Input value={form.platform} maxLength={100} autoComplete="off" onChange={(e) => update("platform", e.target.value)} placeholder={t.writings.editor.platformPlaceholder} />
        </label>
      </section>

      {form.category === "diger" && (isNew || writing) && <StyleRouteField value={route} owner={routeOwner} onChange={(next) => update("style", next)} disabled={saving} />}

      {showRecipients && (
        <RecipientsField
          value={recipients}
          loading={savedRecipients === null && form.recipients === null}
          error={form.recipients === null ? recipientsError : null}
          onRetry={() => void loadRecipients()}
          onChange={(people) => update("recipients", people)}
          disabled={saving}
        />
      )}

      <WrittenOnField value={form} birthDate={birthDate} onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))} />

      <BodyField
        body={form.body}
        source={form.source}
        category={form.category}
        importing={fileImport.importing}
        disabled={saving}
        onBodyChange={(body) => update("body", body)}
        onSourceRemove={() => update("source", null)}
        onFile={(file) => void fileImport.importFile(file)}
        onError={setError}
      >
        <SaveBar
          state={dirty ? "dirty" : isNew ? "waiting" : "saved"}
          message={[dirty ? t.writings.editor.unsaved : t.writings.editor.allSaved, t.writings.editor.chars(form.body.length), t.writings.editor.words(countWords(form.body)), dirty && missing.length > 0 ? t.writings.editor.missingList(missing.join(", ")) : ""].filter(Boolean).join(" · ")}
          short={dirty ? t.writings.editor.unsaved : t.writings.editor.allSaved}
          shortcut={t.writings.editor.saveKeys}
          saveLabel={isNew ? t.writings.editor.addWriting : t.common.save}
          saving={saving}
          canSave={canSave}
          onSave={() => void save()}
          discardLabel={dirty ? t.common.cancel : undefined}
          onDiscard={dirty ? () => setConfirmDiscard(true) : undefined}
          dock={dock}
          className="border-t border-border/60 pt-4"
        />
      </BodyField>

      <LinksField links={form.links} onChange={(links) => update("links", links)} onError={setError} />

      <AttachmentsSection
        owner={{ kind: "writing", key: writing?.id ?? "" }}
        emptyHint={t.writings.editor.photosEmptyHint}
        photos={photos}
        hasOwner={!isNew}
        onAdded={onPhotoAdded}
        onUpdated={onPhotoUpdated}
        onRemoved={onPhotoRemoved}
      />

      {!isNew && writing && <SpecterVisibility recordKey={`writing:${writing.id}`} className="border-t border-border pt-5" />}

      {!isNew && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
          <div className="space-y-0.5">
            <Text variant="body" className="font-medium text-foreground">
              {t.writings.editor.deleteTitle}
            </Text>
            <Text variant="small">{t.writings.editor.deleteHint}</Text>
          </div>
          <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)} disabled={deleting}>
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />} {t.common.delete}
          </Button>
        </div>
      )}

      <ImportChoiceDialog pending={fileImport.pending} onClose={() => fileImport.setPending(null)} onChoose={fileImport.apply} />
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={t.writings.editor.discardTitle}
        body={t.writings.editor.discardBody}
        confirmLabel={t.writings.editor.discard}
        onConfirm={() => {
          setNotice(null);
          setForm(saved);
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t.writings.editor.confirmDeleteTitle}
        body={t.writings.editor.confirmDeleteBody}
        confirmLabel={t.writings.editor.deleteForever}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
