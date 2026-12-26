import type { Name } from "../names";
import type { Genre } from "./catalogue";

export const GENRE_NAMES: Record<Genre, Name> = {
  pop: { tr: "Pop", en: "Pop" },
  rock: { tr: "Rock", en: "Rock" },
  metal: { tr: "Metal", en: "Metal" },
  punk: { tr: "Punk", en: "Punk" },
  jazz: { tr: "Caz", en: "Jazz" },
  blues: { tr: "Blues", en: "Blues" },
  soul: { tr: "Soul", en: "Soul" },
  funk: { tr: "Funk", en: "Funk" },
  disco: { tr: "Disko", en: "Disco" },
  rnb: { tr: "R&B", en: "R&B" },
  hiphop: { tr: "Hip hop", en: "Hip hop" },
  electronic: { tr: "Elektronik", en: "Electronic" },
  house: { tr: "House", en: "House" },
  lofi: { tr: "Lo-fi", en: "Lo-fi" },
  ambient: { tr: "Ambient", en: "Ambient" },
  classical: { tr: "Klasik", en: "Classical" },
  country: { tr: "Country", en: "Country" },
  folk: { tr: "Folk", en: "Folk" },
  reggae: { tr: "Reggae", en: "Reggae" },
  latin: { tr: "Latin", en: "Latin" },
};
