import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ServeConfig, ServeStatus } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const S = () => t.chat.settings;

async function openSettings(tab?: keyof ReturnType<typeof S>["tabs"]) {
  render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
  const button = await screen.findByRole("button", { name: new RegExp(`^${t.chat.page.settings} · `) });
  await waitFor(() => expect(button).toHaveAccessibleName(new RegExp("Claude")));
  await userEvent.click(button);
  const dialog = await screen.findByRole("dialog");
  if (tab) await userEvent.click(within(dialog).getByRole("tab", { name: new RegExp(S().tabs[tab]) }));
  return dialog;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  installBackend({ chat_settings_set: (a: { settings: unknown }) => a.settings });
});

afterEach(() => resetComposerDrafts());

describe("chat settings", () => {
  test(
    "opens on the model when connected and every tab shows its panel",
    inLanguages(async () => {
      const dialog = await openSettings();
      const tabs = within(dialog).getByRole("tablist", { name: S().title });
      expect(within(tabs).getByRole("tab", { selected: true })).toHaveTextContent(S().tabs.model);
      for (const key of ["connection", "specter", "research", "tools", "media", "generation", "server", "model"] as const) {
        await userEvent.click(within(tabs).getByRole("tab", { name: new RegExp(S().tabs[key]) }));
        expect(within(dialog).getByRole("tabpanel", { name: S().tabs[key] })).toBeInTheDocument();
      }
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      document.body.innerHTML = "";
    }),
  );

  test("the sections are one tablist that the arrow keys, Home and End move through", async () => {
    const dialog = await openSettings();
    expect(within(dialog).getAllByRole("tablist")).toHaveLength(1);
    const tabs = within(dialog).getByRole("tablist", { name: S().title });
    const selected = () => within(tabs).getByRole("tab", { selected: true });
    expect(selected()).toHaveTextContent(S().tabs.model);
    expect(within(tabs).getAllByRole("tab").filter((tab) => tab.tabIndex === 0)).toEqual([selected()]);
    selected().focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(selected()).toHaveTextContent(S().tabs.specter);
    expect(selected()).toHaveFocus();
    expect(within(dialog).getByRole("tabpanel", { name: S().tabs.specter })).toHaveAttribute("id", selected().getAttribute("aria-controls"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(selected()).toHaveTextContent(S().tabs.connection);
    await userEvent.keyboard("{ArrowUp}");
    expect(selected()).toHaveTextContent(S().tabs.server);
    await userEvent.keyboard("{Home}");
    expect(selected()).toHaveTextContent(S().tabs.connection);
    await userEvent.keyboard("{End}");
    expect(selected()).toHaveTextContent(S().tabs.server);
    expect(selected()).toHaveFocus();
  });

  test("choosing another model and saving stores it and says it is saved", async () => {
    const dialog = await openSettings();
    await userEvent.click(within(dialog).getByRole("option", { name: /^Opus/ }));
    await userEvent.click(within(dialog).getByRole("radio", { name: new RegExp(S().efforts.high.label) }));
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { model: "opus", effort: "high" } }));
    expect(await within(dialog).findByRole("button", { name: S().saved })).toBeInTheDocument();
  });

  test("a custom model name cannot be saved empty", async () => {
    const dialog = await openSettings();
    await userEvent.click(within(dialog).getByRole("option", { name: new RegExp(S().otherModel) }));
    const input = within(dialog).getByPlaceholderText(S().otherModelPlaceholder);
    expect(input).toHaveValue("haiku");
    await userEvent.clear(input);
    await userEvent.type(input, "   ");
    expect(within(dialog).getByRole("button", { name: t.common.save })).toBeDisabled();
    await userEvent.type(input, "claude-next  ");
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { model: "claude-next" } }));
  });

  test("a failed save keeps the dialog open with the reason", async () => {
    onCommand("chat_settings_set", () => {
      throw { code: "io", message: "Ayarlar yazılamadı." };
    });
    const dialog = await openSettings();
    await userEvent.click(within(dialog).getByRole("option", { name: /^Sonnet/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.save }));
    expect(await within(dialog).findByText("Ayarlar yazılamadı.")).toBeInTheDocument();
  });

  test("research numbers can be stepped, typed and are kept within their range", async () => {
    const dialog = await openSettings("research");
    const R = S().research;
    const queries = within(dialog).getByRole("spinbutton", { name: R.queries.label });
    const start = Number(queries.getAttribute("aria-valuenow"));
    await userEvent.click(within(dialog).getByRole("button", { name: S().increase(R.queries.label) }));
    expect(queries).toHaveAttribute("aria-valuenow", String(start + 1));
    await userEvent.clear(queries);
    await userEvent.type(queries, "99{Enter}");
    expect(queries).toHaveAttribute("aria-valuenow", "10");
    expect(within(dialog).getByRole("button", { name: S().increase(R.queries.label) })).toBeDisabled();
    const context = within(dialog).getByRole("spinbutton", { name: R.context.label });
    await userEvent.clear(context);
    await userEvent.type(context, "abc");
    await userEvent.tab();
    expect(context).toHaveAttribute("aria-valuenow", "250000");
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { queryCount: 10, contextTokens: 250000 } }));
  });

  test("defaults put the numbers back without changing the provider", async () => {
    onCommand("chat_settings_get", { ...fixture("chat_settings_get"), queryCount: 9, maxTurns: 80 });
    const dialog = await openSettings("research");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(S().defaults) }));
    expect(within(dialog).getByRole("spinbutton", { name: S().research.queries.label })).toHaveAttribute("aria-valuenow", "5");
    expect(within(dialog).getByRole("spinbutton", { name: S().research.turns.label })).toHaveAttribute("aria-valuenow", "24");
  });
});

describe("server settings", () => {
  let status: ServeStatus;

  beforeEach(() => {
    status = fixture("serve_status") as ServeStatus;
    onCommands({
      serve_status: () => status,
      serve_configure: (a: { config: ServeConfig }) => {
        status = { ...status, config: a.config, running: a.config.enabled, address: a.config.enabled ? `http://127.0.0.1:${a.config.port}/v1` : null, mcpAddress: a.config.enabled ? `http://127.0.0.1:${a.config.port}/mcp` : null };
        return status;
      },
    });
  });

  test(
    "the subscription terms line is shown every time the tab opens, in each language",
    inLanguages(async (lang) => {
      const line = lang === "tr" ? "Abonelikle kullanıyorsan sağlayıcının koşullarına uymak senin sorumluluğundadır." : "If you use it with a subscription, following the provider's terms is your responsibility.";
      expect(S().server.subscriptionTerms).toBe(line);
      for (let opened = 0; opened < 2; opened += 1) {
        const dialog = await openSettings("server");
        expect(within(dialog).getByText(line)).toBeInTheDocument();
        await userEvent.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        document.body.innerHTML = "";
      }
    }),
  );

  test("turning the server on shows its addresses", async () => {
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.click(within(dialog).getByRole("switch", { name: L.enable }));
    await waitFor(() => expect(commandCalls("serve_configure")[0]?.args).toMatchObject({ config: { enabled: true } }));
    expect(await within(dialog).findByText("http://127.0.0.1:7731/v1")).toBeInTheDocument();
    expect(within(dialog).getByText("http://127.0.0.1:7731/mcp")).toBeInTheDocument();
  });

  test("a port below 1024 cannot be applied and a valid one is", async () => {
    const dialog = await openSettings("server");
    const L = S().server;
    const port = within(dialog).getByLabelText(L.port);
    await userEvent.clear(port);
    await userEvent.type(port, "80");
    expect(port).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("button", { name: L.applyPort })).toBeDisabled();
    await userEvent.clear(port);
    await userEvent.type(port, "8123");
    await userEvent.click(within(dialog).getByRole("button", { name: L.applyPort }));
    await waitFor(() => expect(commandCalls("serve_configure")[0]?.args).toMatchObject({ config: { port: 8123 } }));
  });

  test("a new key is shown once and the limits are checked first", async () => {
    onCommand("serve_key_create", { key: { ...status.keys[0], id: "n".repeat(32), name: "Telefon" }, secret: "bsk_live_7Q2w9Xc4" });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.type(within(dialog).getByLabelText(L.keyName), "Telefon");
    const rate = within(dialog).getAllByLabelText(new RegExp(L.rateLimit))[0];
    await userEvent.type(rate, "20000");
    expect(within(dialog).getByText(L.rateLimitInvalid)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: new RegExp(L.createKey) })).toBeDisabled();
    await userEvent.clear(rate);
    await userEvent.type(rate, "1.000");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(L.createKey) }));
    await waitFor(() => expect(commandCalls("serve_key_create")[0]?.args).toMatchObject({ name: "Telefon", limits: { rateLimit: 1000 } }));
    expect(await within(dialog).findByText("bsk_live_7Q2w9Xc4")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: L.done }));
    expect(within(dialog).queryByText("bsk_live_7Q2w9Xc4")).not.toBeInTheDocument();
  });

  test("a new key can be given its owner while it is created, and the owner is optional", async () => {
    const ayse = { id: "a".repeat(32), name: "Ayşe Kaya", nickname: null, relation: "kızım", title: null, organization: null, description: null, rol: null, yakinlik: null, dates: [], contacts: [], source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: 1, updatedAt: 1 };
    onCommands({
      people_search: () => ({ items: [ayse], total: 1 }),
      person_get: (a: { id: string }) => (a.id === ayse.id ? ayse : null),
      serve_key_create: { key: { ...status.keys[0], id: "n".repeat(32), name: "Ayşe" }, secret: "bsk_live_owner" },
      serve_key_set_person: (a: { personId: string | null }) => ({ ...status.keys[0], id: "n".repeat(32), personId: a.personId }),
    });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.type(within(dialog).getByLabelText(L.keyName), "Ayşe");
    await userEvent.click(within(dialog).getAllByRole("button", { name: L.keyPerson })[0]);
    await userEvent.click(await screen.findByRole("option", { name: /Ayşe Kaya/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(L.createKey) }));
    await waitFor(() => expect(commandCalls("serve_key_set_person")[0]?.args).toEqual({ id: "n".repeat(32), personId: ayse.id }));
    expect(await within(dialog).findByText("bsk_live_owner")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: L.done }));
    await userEvent.type(within(dialog).getByLabelText(L.keyName), "Ben");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(L.createKey) }));
    await waitFor(() => expect(commandCalls("serve_key_create")).toHaveLength(2));
    expect(commandCalls("serve_key_set_person")).toHaveLength(1);
  });

  test("a key whose owner can't be saved still shows its secret and says what went wrong", async () => {
    const ayse = { id: "a".repeat(32), name: "Ayşe Kaya", nickname: null, relation: "kızım", title: null, organization: null, description: null, rol: null, yakinlik: null, dates: [], contacts: [], source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: 1, updatedAt: 1 };
    onCommands({
      people_search: () => ({ items: [ayse], total: 1 }),
      person_get: (a: { id: string }) => (a.id === ayse.id ? ayse : null),
      serve_key_create: { key: { ...status.keys[0], id: "n".repeat(32), name: "Ayşe" }, secret: "bsk_live_kept" },
      serve_key_set_person: () => {
        throw { code: "validation", message: "Bu kişi artık Kişiler'de yok." };
      },
    });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.type(within(dialog).getByLabelText(L.keyName), "Ayşe");
    await userEvent.click(within(dialog).getAllByRole("button", { name: L.keyPerson })[0]);
    await userEvent.click(await screen.findByRole("option", { name: /Ayşe Kaya/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(L.createKey) }));
    const secret = await within(dialog).findByText("bsk_live_kept");
    const note = await within(dialog).findByText(L.keyMadePersonFailed("Bu kişi artık Kişiler'de yok."));
    const panel = secret.closest("[role=status]") as HTMLElement;
    expect(panel).toContainElement(note);
    expect(within(dialog).getByLabelText(L.keyName).closest("form")).not.toContainElement(note);
    await userEvent.click(within(panel).getByRole("button", { name: L.done }));
    expect(within(dialog).queryByText(L.keyMadePersonFailed("Bu kişi artık Kişiler'de yok."))).not.toBeInTheDocument();
  });

  test("a key that can't be created says why right under the create form", async () => {
    onCommand("serve_key_create", () => {
      throw { code: "validation", message: "Anahtar oluşturulamadı." };
    });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.type(within(dialog).getByLabelText(L.keyName), "Telefon");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(L.createKey) }));
    const note = await within(dialog).findByText("Anahtar oluşturulamadı.");
    expect(within(dialog).getByLabelText(L.keyName).closest("form")).toContainElement(note);
    expect(note.closest("[role=alert]")).not.toBeNull();
  });

  test("a key whose owner was deleted says so, and its owner can be cleared", async () => {
    status = { ...status, keys: status.keys.map((k, i) => (i === 0 ? { ...k, personId: "z".repeat(32) } : k)) };
    onCommands({
      person_get: () => null,
      serve_key_update: (a: { limits: object }) => ({ ...status.keys[0], ...a.limits }),
      serve_key_set_person: (a: { personId: string | null }) => ({ ...status.keys[0], personId: a.personId }),
    });
    const dialog = await openSettings("server");
    const L = S().server;
    expect(await within(dialog).findByText(L.keyPersonMissing)).toBeInTheDocument();
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    const field = within(dialog).getAllByRole("button", { name: L.keyPerson }).at(-1)!;
    expect(field).toHaveTextContent(L.keyPersonDeleted);
    expect(field).not.toHaveTextContent(L.keyPersonNone);
    await userEvent.click(field);
    await userEvent.click(await screen.findByRole("option", { name: L.keyPersonNone }));
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    await waitFor(() => expect(commandCalls("serve_key_set_person")[0]?.args).toEqual({ id: status.keys[0].id, personId: null }));
  });

  test("while a key's owner is still loading its edit field says so, not that the key is tied to no one", async () => {
    status = { ...status, keys: status.keys.map((k, i) => (i === 0 ? { ...k, personId: "y".repeat(32) } : k)) };
    onCommand("person_get", () => new Promise(() => undefined));
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    const field = within(dialog).getAllByRole("button", { name: L.keyPerson }).at(-1)!;
    expect(field).toHaveTextContent(L.keyPersonLoading);
    expect(field).not.toHaveTextContent(L.keyPersonNone);
    expect(field).not.toHaveTextContent(L.keyPersonDeleted);
  });

  test("a failed keep-conversations save shows in the key's form and is gone when the form opens again", async () => {
    onCommands({
      serve_key_update: (a: { limits: object }) => ({ ...status.keys[0], ...a.limits }),
      serve_key_set_keep: () => {
        throw { code: "validation", message: "Saklama ayarı kaydedilemedi." };
      },
    });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    await userEvent.click(within(dialog).getByRole("switch", { name: new RegExp(L.keepConversations) }));
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    const note = await within(dialog).findByText("Saklama ayarı kaydedilemedi.");
    expect(within(dialog).getByRole("button", { name: L.save }).closest("form")).toContainElement(note);
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.cancel }));
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    expect(within(dialog).getByRole("button", { name: L.save })).toBeInTheDocument();
    expect(within(dialog).queryByText("Saklama ayarı kaydedilemedi.")).not.toBeInTheDocument();
  });

  test("keeping conversations is set in the key's form, and a key that keeps them says so", async () => {
    let keep = false;
    onCommands({
      serve_key_update: (a: { limits: object }) => ({ ...status.keys[0], ...a.limits, keep }),
      serve_key_set_keep: (a: { keep: boolean }) => {
        keep = a.keep;
        return { ...status.keys[0], keep };
      },
    });
    const dialog = await openSettings("server");
    const L = S().server;
    expect(within(dialog).queryByRole("switch", { name: new RegExp(L.keepConversations) })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(L.keepBadge)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    await userEvent.click(within(dialog).getByRole("switch", { name: new RegExp(L.keepConversations) }));
    expect(commandCalls("serve_key_set_keep")).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    await waitFor(() => expect(commandCalls("serve_key_set_keep")[0]?.args).toEqual({ id: status.keys[0].id, keep: true }));
    expect(await within(dialog).findByText(L.keepBadge)).toBeInTheDocument();
  });

  test("revoking a key asks first", async () => {
    onCommand("serve_key_revoke", () => status.keys.slice(1));
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.revoke) })[0]);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(L.revokeBody("Open WebUI"));
    await userEvent.click(within(confirm).getByRole("button", { name: L.revoke }));
    await waitFor(() => expect(commandCalls("serve_key_revoke")[0]?.args).toEqual({ id: status.keys[0].id }));
    await waitFor(() => expect(within(dialog).queryByText("Open WebUI")).not.toBeInTheDocument());
  });

  test("editing a key's limits saves them, and a failed save keeps the form open", async () => {
    let fail = true;
    onCommand("serve_key_update", (a: { id: string; limits: { rateLimit: number | null } }) => {
      if (fail) throw { code: "validation", message: "Anahtar güncellenemedi." };
      return { ...status.keys[0], rateLimit: a.limits.rateLimit };
    });
    const dialog = await openSettings("server");
    const L = S().server;
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    const rate = within(dialog).getAllByLabelText(new RegExp(L.rateLimit))[1];
    await userEvent.clear(rate);
    await userEvent.type(rate, "30");
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    const note = await within(dialog).findByText("Anahtar güncellenemedi.");
    const form = within(dialog).getByRole("button", { name: L.save }).closest("form") as HTMLElement;
    expect(form).toContainElement(note);
    expect(form).toContainElement(rate);
    expect(within(dialog).getByRole("button", { name: L.save })).toBeEnabled();
    await userEvent.click(within(form).getByRole("button", { name: t.common.cancel }));
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    expect(within(dialog).queryByText("Anahtar güncellenemedi.")).not.toBeInTheDocument();
    await userEvent.clear(within(dialog).getAllByLabelText(new RegExp(L.rateLimit))[1]);
    await userEvent.type(within(dialog).getAllByLabelText(new RegExp(L.rateLimit))[1], "30");
    fail = false;
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    await waitFor(() => expect(within(dialog).queryByRole("button", { name: L.save })).not.toBeInTheDocument());
    expect(commandCalls("serve_key_update").at(-1)?.args).toMatchObject({ id: status.keys[0].id, limits: { rateLimit: 30 } });
  });

  test("a key that knows who uses it can forget them", async () => {
    onCommand("serve_key_forget_speaker", () => status.keys.map((k) => ({ ...k, speaker: null })));
    const dialog = await openSettings("server");
    await userEvent.click(within(dialog).getByRole("button", { name: S().server.forgetSpeaker("Deniz") }));
    await waitFor(() => expect(commandCalls("serve_key_forget_speaker")[0]?.args).toEqual({ id: status.keys[1].id }));
    await waitFor(() => expect(within(dialog).queryByRole("button", { name: S().server.forgetSpeaker("Deniz") })).not.toBeInTheDocument());
  });

  test("a key is tied to the person it belongs to and can be untied again", async () => {
    const ayse = { id: "a".repeat(32), name: "Ayşe Kaya", nickname: null, relation: "kızım", title: null, organization: null, description: null, rol: null, yakinlik: null, dates: [], contacts: [], source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: 1, updatedAt: 1 };
    let owner: string | null = null;
    onCommands({
      people_search: () => ({ items: [ayse], total: 1 }),
      person_get: (a: { id: string }) => (a.id === ayse.id ? ayse : null),
      serve_key_update: (a: { limits: object }) => ({ ...status.keys[0], ...a.limits, personId: owner }),
      serve_key_set_person: (a: { personId: string | null }) => {
        owner = a.personId;
        return { ...status.keys[0], personId: owner };
      },
    });
    const dialog = await openSettings("server");
    const L = S().server;
    const pick = async (name: string | RegExp) => {
      await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
      await userEvent.click(within(dialog).getAllByRole("button", { name: L.keyPerson }).at(-1)!);
      await userEvent.click(await screen.findByRole("option", { name }));
      await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    };
    await pick(/Ayşe Kaya/);
    await waitFor(() => expect(commandCalls("serve_key_set_person")[0]?.args).toEqual({ id: status.keys[0].id, personId: ayse.id }));
    expect(await within(dialog).findByText(L.keyPersonBadge("Ayşe Kaya"))).toBeInTheDocument();
    await pick(L.keyPersonNone);
    await waitFor(() => expect(commandCalls("serve_key_set_person")[1]?.args).toEqual({ id: status.keys[0].id, personId: null }));
    await waitFor(() => expect(within(dialog).queryByText(L.keyPersonBadge("Ayşe Kaya"))).not.toBeInTheDocument());
    await userEvent.click(within(dialog).getAllByRole("button", { name: new RegExp(L.edit) })[0]);
    await userEvent.click(within(dialog).getByRole("button", { name: L.save }));
    await waitFor(() => expect(commandCalls("serve_key_update")).toHaveLength(3));
    expect(commandCalls("serve_key_set_person")).toHaveLength(2);
  });

  test("the usage snippets switch between MCP clients and the OpenAI API", async () => {
    const dialog = await openSettings("server");
    const L = S().server;
    expect(within(dialog).getByText(/claude mcp add --transport http elif-aksoy/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("radio", { name: L.mcpClients.codex.label }));
    expect(within(dialog).getByText(/\[mcp_servers\.elif-aksoy\]/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("radio", { name: L.mcpClients.grok.label }));
    expect(within(dialog).getByText(/grok mcp add --transport http elif-aksoy/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("radio", { name: L.usageKinds.openai }));
    await userEvent.click(within(dialog).getByRole("radio", { name: "Python" }));
    expect(within(dialog).getByText(/from openai import OpenAI/)).toBeInTheDocument();
  });

  test("a failed status load says so", async () => {
    onCommand("serve_status", () => {
      throw { code: "io", message: "Sunucu durumu okunamadı." };
    });
    const dialog = await openSettings("server");
    expect(await within(dialog).findByText("Sunucu durumu okunamadı.")).toBeInTheDocument();
  });
});
