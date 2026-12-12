import assert from "node:assert/strict";
import test from "node:test";
import { faceSearchAuditSchema, faceSearchConsentSchema } from "../src/routes/faceSearch.js";
import { studentSchema } from "../src/routes/students.js";
import { staffSchema } from "../src/routes/staff.js";

test("face matching consent is explicitly boolean and defaults off on new records", () => {
  const student = {
    studentId: "MAU-001",
    firstName: "Aster",
    lastName: "Example",
    dateOfBirth: "2005-04-15",
    college: "College of Science",
    department: "Computer Science",
    degreeProgram: "BSc Computer Science",
    motherName: "Martha Example",
    emergencyContactName: "Abel Example",
    emergencyContactPhone: "+251911000000",
    woreda: "01",
    kebele: "02",
    zone: "Example Zone",
    region: "Example Region",
    nationality: "Ethiopian",
  };
  const staff = {
    staffId: "STAFF-001",
    firstName: "Aster",
    lastName: "Example",
    jobTitle: "Lecturer",
  };

  assert.equal(studentSchema.parse(student).faceSearchOptIn, false);
  assert.equal(staffSchema.parse(staff).faceSearchOptIn, false);
  assert.equal(studentSchema.parse({ ...student, faceSearchOptIn: true }).faceSearchOptIn, true);
  assert.equal(staffSchema.safeParse({ ...staff, faceSearchOptIn: "on" }).success, false);
  assert.equal(faceSearchConsentSchema.safeParse({ optIn: true }).success, true);
  assert.equal(faceSearchConsentSchema.safeParse({ optIn: "true" }).success, false);
});

test("face scan audit records counts without accepting image or match data", () => {
  const scan = {
    candidateCount: 12,
    faceCount: 1,
    suggestionCount: 3,
    status: "suggestions",
  };

  assert.equal(faceSearchAuditSchema.safeParse(scan).success, true);
  assert.equal(faceSearchAuditSchema.safeParse({ ...scan, status: "accepted" }).success, false);
  assert.equal(faceSearchAuditSchema.safeParse({ ...scan, suggestionCount: 6 }).success, false);
  assert.equal(faceSearchAuditSchema.safeParse({ ...scan, image: "base64" }).success, false);
});
