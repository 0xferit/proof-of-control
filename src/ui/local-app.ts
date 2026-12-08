import { LOCAL_ABOUT_FIELDS, LOCAL_ABOUT_PATH, type LocalAbout } from "../local/about";
import { BYTE_HEX_DIGITS, HEX_DIGIT_CLASS, SHA256_BYTES } from "../protocol";

const SHA256_HEX = new RegExp(`^[${HEX_DIGIT_CLASS}]{${SHA256_BYTES * BYTE_HEX_DIGITS}}$`);

function isLocalAbout(value: unknown): value is LocalAbout {
  const about = value as Partial<LocalAbout> | null;
  return (
    LOCAL_ABOUT_FIELDS.every(
      (field) => typeof about?.[field] === "string" && about[field] !== "",
    ) && SHA256_HEX.test(about?.sha256 ?? "")
  );
}

/** The local app's version and SHA-256 (in hex), or null when it gives no usable response. */
export async function fetchLocalAbout(): Promise<LocalAbout | null> {
  try {
    const response = await fetch(LOCAL_ABOUT_PATH);
    const body: unknown = await response.json();
    return response.ok && isLocalAbout(body) ? body : null;
  } catch {
    return null;
  }
}
