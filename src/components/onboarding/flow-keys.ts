// The onboarding flow's query key and its "Save and exit" mark, on their own so
// the signed-in layout's redirect (onboarding-redirect.tsx) can read them
// without pulling the whole flow and every step's cards into every page's
// first load.
export const FLOW_KEY = ["onboarding-flow"] as const;
export const LATER_KEY = "applynow-onboarding-later";
