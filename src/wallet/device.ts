/** The parts of `navigator` that tell a phone or tablet from a computer. */
export type NavigatorLike = {
  userAgentData?: { mobile?: boolean };
  userAgent: string;
  maxTouchPoints: number;
};

const PHONE_OR_TABLET = /iPhone|iPad|iPod|Android|Mobile/i;
const MAC = /Macintosh/;
const IPAD_MIN_TOUCH_POINTS = 2;

/** Whether the page runs on a phone or tablet, counting an iPad that reports itself as a Mac. */
export function isPhoneOrTablet(navigatorLike: NavigatorLike): boolean {
  const { userAgentData, userAgent, maxTouchPoints } = navigatorLike;
  const iPadAsMac = MAC.test(userAgent) && maxTouchPoints >= IPAD_MIN_TOUCH_POINTS;
  return userAgentData?.mobile === true || PHONE_OR_TABLET.test(userAgent) || iPadAsMac;
}
