export const example = {
  requestId: "req_8d6a21",
  status: 200,
  success: true,
  timestamp: "2026-05-14T09:41:00Z",
  data: {
    id: 1042,
    name: "Alex Morgan",
    email: "alex@example.com",
    role: "admin",
    active: true,
    preferences: { theme: "system", locale: "en-US", notifications: true },
    teams: ["Engineering", "Design"],
    projects: [
      { id: 1, name: "Mobile app", archived: false },
      { id: 2, name: "Web platform", archived: false },
      { id: 3, name: "Prototype", archived: true },
    ],
  },
  links: { self: "/api/users/1042", teams: "/api/users/1042/teams" },
  meta: { version: "2.1", durationMs: 18.7, cached: false },
  error: null,
};
