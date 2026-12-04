export const format = {
  date: (y: string, m: string, d: string) => `${d}/${m}/${y}`,
  hoursMinutes: (h: string, m: string) => `${h} sa ${m} dk`,
  minutesSeconds: (m: string, s: string) => `${m} dk ${s} sn`,
  seconds: (s: string) => `${s} sn`,
  justNow: "az önce",
  secondsAgo: (n: string) => `${n} sn önce`,
  minutesAgo: (n: string) => `${n} dk önce`,
  hoursAgo: (n: string) => `${n} sa önce`,
};
