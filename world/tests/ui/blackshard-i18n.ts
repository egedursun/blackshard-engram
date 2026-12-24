const said = (key: string) => (...values: unknown[]) => [key, ...values].join(" ");

export const t = {
  chat: {
    tools: new Proxy({} as Record<string, unknown>, {
      get: (_, key) => (key === "jsonInvalidAt" || key === "jsonSkipped" ? said(String(key)) : String(key)),
    }),
  },
};
