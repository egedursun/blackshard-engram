import { call } from "./core";
import type { PersonRecord } from "./people";
import type { WritingDto } from "./writings";
import type { Rol, Yakinlik } from "./post";

export interface StyleForm {
  paragraphs: number;
  sends: boolean;
  units: number;
  needed: number;
  sampled: boolean;
}

export interface StyleCell {
  rol: Rol;
  yakinlik: Yakinlik;
  chat: StyleForm;
  long: StyleForm;
  people: number;
}

export interface StyleOverview {
  cells: StyleCell[];
  self: StyleForm;
  public: StyleForm;
}

export interface StyleProgress {
  labelled: number;
  total: number;
  skipped: number;
  pending: number;
  calls: number;
  needed: number;
  sampled: number;
  forms: number;
}

export type StyleChannel = "chat" | "long";
export type StyleTarget = "self" | "public" | "recipient";

export const styleApi = {
  styleOverview: () => call<StyleOverview>("style_overview"),
  writingRecipients: (id: string) => call<PersonRecord[]>("writing_recipients_get", { id }),
  setWritingRecipients: (id: string, personIds: string[]) => call<PersonRecord[]>("writing_recipients_set", { id, personIds }),
  setWritingStyle: (id: string, channel: StyleChannel | null, target: StyleTarget | null) => call<WritingDto>("writing_style_set", { id, channel, target }),
};
