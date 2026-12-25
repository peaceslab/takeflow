export const routing = {
  locales: ["zh"],
  defaultLocale: "zh",
} as const;

export type AppLocale = (typeof routing.locales)[number];
