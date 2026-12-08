export const LOCAL_ABOUT_PATH = "/local/about";

export const LOCAL_ABOUT_FIELDS = ["version", "sha256"] as const;

export type LocalAbout = Record<(typeof LOCAL_ABOUT_FIELDS)[number], string>;
