import { FRAGMENT_MARKER } from "../protocol";

export const ROUTES = {
  create: "/",
  request: "/request",
  sign: "/sign",
  answer: "/answer",
} as const;

export type Route = (typeof ROUTES)[keyof typeof ROUTES];

/** A route path carrying `fragment`, the one place the `path#fragment` link format is built. */
export function withFragment(route: Route, fragment: string): string {
  return `${route}${FRAGMENT_MARKER}${fragment}`;
}

/** The code after the leading marker of a location hash. */
export function fragmentOf(hash: string): string {
  return hash.startsWith(FRAGMENT_MARKER) ? hash.slice(FRAGMENT_MARKER.length) : hash;
}
