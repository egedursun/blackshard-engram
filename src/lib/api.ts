import { openExternal } from "./api/core";
import { archiveApi } from "./api/archive";
import { artifactApi } from "./api/artifacts";
import { automationApi } from "./api/automation";
import { chatApi } from "./api/chat";
import { collectiveApi } from "./api/collective";
import { talkApi } from "./api/talk";
import { legalApi } from "./api/legal";
import { engramApi } from "./api/engram";
import { engraveApi } from "./api/engrave";
import { entryApi } from "./api/entries";
import { experienceApi } from "./api/experiences";
import { faceApi } from "./api/face";
import { generationApi } from "./api/generation";
import { perceptionApi } from "./api/perception";
import { bodyApi } from "./api/body";
import { dnaApi } from "./api/dna";
import { photoApi } from "./api/photos";
import { peopleApi } from "./api/people";
import { postApi } from "./api/post";
import { mediaApi } from "./api/media";
import { mobileApi } from "./api/mobile";
import { profileApi } from "./api/profiles";
import { profilePhotoApi } from "./api/profile-photo";
import { searchApi } from "./api/search";
import { serveApi } from "./api/serve";
import { specterApi } from "./api/specters";
import { styleApi } from "./api/style";
import { toolApi } from "./api/tools";
import { updatesApi } from "./api/updates";
import { voiceApi } from "./api/voice";
import { writingApi } from "./api/writings";

export { BackendError, fileUrl, toBackendError } from "./api/core";
export type * from "./api/archive";
export type * from "./api/artifacts";
export type * from "./api/automation";
export type * from "./api/chat";
export type * from "./api/collective";
export type * from "./api/talk";
export type * from "./api/legal";
export type * from "./api/mobile";
export { MICRO_PER_CREDIT } from "./api/collective";
export type * from "./api/engram";
export type * from "./api/engrave";
export type * from "./api/generation";
export type * from "./api/perception";
export type * from "./api/entries";
export type * from "./api/experiences";
export type * from "./api/face";
export type * from "./api/body";
export type * from "./api/dna";
export type * from "./api/photos";
export type * from "./api/people";
export type * from "./api/post";
export { CLOSENESS, ROLES, WRITING_CATEGORIES } from "./api/post";
export type * from "./api/media";
export type * from "./api/profiles";
export type * from "./api/profile-photo";
export type * from "./api/search";
export type * from "./api/serve";
export type * from "./api/specters";
export type * from "./api/style";
export type * from "./api/tools";
export type * from "./api/updates";
export type * from "./api/voice";
export type * from "./api/writings";

export const api = {
  ...specterApi,
  ...profileApi,
  ...profilePhotoApi,
  ...entryApi,
  ...photoApi,
  ...peopleApi,
  ...postApi,
  ...mediaApi,
  ...mobileApi,
  ...writingApi,
  ...voiceApi,
  ...faceApi,
  ...bodyApi,
  ...dnaApi,
  ...generationApi,
  ...perceptionApi,
  ...chatApi,
  ...artifactApi,
  ...archiveApi,
  ...automationApi,
  ...toolApi,
  ...experienceApi,
  ...searchApi,
  ...serveApi,
  ...collectiveApi,
  ...talkApi,
  ...legalApi,
  ...engramApi,
  ...engraveApi,
  ...styleApi,
  ...updatesApi,
  openExternal,
};
