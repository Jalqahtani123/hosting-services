import { describe, expect, it } from "vitest";
import { DICT } from "@/lib/i18n-dict";
import {
  DOCTOR_IDS,
  DOCTOR_SAMPLES,
  applyDoctorFix,
  diagnoseSample,
  doctorLog,
  initialDoctor,
  undoDoctorFix,
} from "@/lib/demo-doctor";

describe("demo crash doctor samples", () => {
  it("has the three samples with realistic multi-line logs", () => {
    expect([...DOCTOR_IDS]).toEqual(["oom", "port", "eula"]);
    for (const id of DOCTOR_IDS) expect(DOCTOR_SAMPLES[id].log.length).toBeGreaterThanOrEqual(4);
  });
  it("the real log diagnoser reports the expected finding for each sample", () => {
    expect(diagnoseSample("oom")?.id).toBe("oom");
    expect(diagnoseSample("port")?.id).toBe("port-in-use");
    expect(diagnoseSample("eula")?.id).toBe("eula");
    for (const id of DOCTOR_IDS) expect(diagnoseSample(id)?.id).toBe(DOCTOR_SAMPLES[id].diagnosisId);
  });
  it("EN copy of the translated diagnosis equals the diagnoser text (no drift), AR is distinct Arabic", () => {
    for (const id of DOCTOR_IDS) {
      const d = diagnoseSample(id)!;
      expect(DICT[`demo.dx.${d.id}.t`].en).toBe(d.title);
      expect(DICT[`demo.dx.${d.id}.d`].en).toBe(d.detail);
      for (const s of ["t", "d"]) expect(/[\u0600-\u06FF]/.test(DICT[`demo.dx.${d.id}.${s}`].ar)).toBe(true);
    }
  });
});

describe("demo doctor state machine", () => {
  it("starts with nothing applied", () => {
    expect(initialDoctor()).toEqual({ oom: false, port: false, eula: false });
  });
  it("apply and undo are per sample and idempotent", () => {
    let s = initialDoctor();
    s = applyDoctorFix(s, "oom");
    expect(s).toEqual({ oom: true, port: false, eula: false });
    expect(applyDoctorFix(s, "oom")).toBe(s);
    s = applyDoctorFix(s, "eula");
    s = undoDoctorFix(s, "oom");
    expect(s).toEqual({ oom: false, port: false, eula: true });
    expect(undoDoctorFix(s, "oom")).toBe(s);
  });
  it("does not mutate the previous state and reset is a fresh initial state", () => {
    const a = initialDoctor();
    applyDoctorFix(a, "port");
    expect(a.port).toBe(false);
    expect(initialDoctor()).not.toBe(a);
  });
  it("the log gains the post-fix lines only while the fix is applied", () => {
    for (const id of DOCTOR_IDS) {
      const before = doctorLog(id, false);
      const after = doctorLog(id, true);
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after.length).toBeGreaterThan(before.length);
      expect(after.at(-1)).toMatch(/Done \(/);
      expect(doctorLog(id, false)).toEqual(DOCTOR_SAMPLES[id].log);
    }
  });
  it("every fix and tab label has EN and AR copy", () => {
    for (const id of DOCTOR_IDS) for (const k of [`demo.doc.tab.${id}`, `demo.doc.fix.${id}`]) expect(DICT[k].ar).not.toBe(DICT[k].en);
  });
});
