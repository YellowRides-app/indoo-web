/** Screens pushed on top of the contact / group info screen. */
export type InfoRoute =
  | { name: "media" }
  | { name: "starred" }
  | { name: "theme" }
  | { name: "members"; search: boolean }
  | { name: "edit" };
