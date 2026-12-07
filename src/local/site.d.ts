declare module "virtual:local-site" {
  export const files: import("./server").SiteFile[];
  export const headers: Record<string, string>;
  export const version: string;
}
