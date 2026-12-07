import { basename, dirname } from "node:path";
import { defineConfig, type Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };
import { builtHeaderRules, builtSiteDirectory, siteFiles } from "./scripts/deploy.mjs";
import { parseHeaders } from "./scripts/headers.ts";

export const LOCAL_OUT_DIR = dirname(packageJson.config.localApp);
export const LOCAL_FILE = basename(packageJson.config.localApp);
const SITE_MODULE = "virtual:local-site";
const RESOLVED_SITE_MODULE = `\0${SITE_MODULE}`;
const BASE64_ENCODING = "base64";

function embeddedSite(): Plugin {
  return {
    name: "local-site",
    resolveId: (id) => (id === SITE_MODULE ? RESOLVED_SITE_MODULE : undefined),
    async load(id) {
      if (id !== RESOLVED_SITE_MODULE) return undefined;
      const directory = await builtSiteDirectory();
      const files = siteFiles(directory).map(
        ({ path, contentType, content }) =>
          `{ path: ${JSON.stringify(path)}, contentType: ${JSON.stringify(contentType)}, content: Buffer.from(${JSON.stringify(content.toString(BASE64_ENCODING))}, ${JSON.stringify(BASE64_ENCODING)}) }`,
      );
      const headers = parseHeaders(builtHeaderRules(directory));
      return [
        `export const files = [${files.join(", ")}];`,
        `export const headers = ${JSON.stringify(headers)};`,
        `export const version = ${JSON.stringify(packageJson.version)};`,
      ].join("\n");
    },
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [embeddedSite()],
  build: {
    ssr: "src/local/main.ts",
    outDir: LOCAL_OUT_DIR,
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: LOCAL_FILE } },
  },
  ssr: { target: "node", noExternal: true },
});
