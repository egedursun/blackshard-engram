import { call } from "./core";

export interface TermsStatus {
  acceptedVersion: string | null;
  currentVersion: string;
}

export const legalApi = {
  termsStatus: () => call<TermsStatus>("terms_status"),
  termsAccept: () => call<TermsStatus>("terms_accept"),
};
