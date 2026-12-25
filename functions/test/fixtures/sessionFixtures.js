export function createActors() {
  return {
    student: { accountType: "student", roles: { student: true } },
    teacher: { accountType: "teacher", roles: { teacher: true } },
    superAdmin: { accountType: "teacher", roles: { platformAdmin: true, teacher: true } },
    guest: { accountType: "anonymousGuest", roles: {} }
  };
}

export function makeSessionControl(overrides = {}) {
  return {
    status: "idle",
    generation: 0,
    activeSessionId: null,
    primaryTeacherUid: null,
    members: {},
    teacherViews: {},
    lease: { heartbeatAt: null, expiresAt: null, graceUntil: null },
    pendingEvent: null,
    ...overrides
  };
}

