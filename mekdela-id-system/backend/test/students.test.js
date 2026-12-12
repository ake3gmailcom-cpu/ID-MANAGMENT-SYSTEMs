import assert from "node:assert/strict";
import test from "node:test";
import { studentSchema } from "../src/routes/students.js";

const validStudent = {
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

test("student registration requires all private student details and date of birth", () => {
  assert.equal(studentSchema.safeParse(validStudent).success, true);

  for (const field of [
    "dateOfBirth",
    "motherName",
    "emergencyContactName",
    "emergencyContactPhone",
    "woreda",
    "kebele",
    "zone",
    "region",
    "nationality",
  ]) {
    const incomplete = { ...validStudent };
    delete incomplete[field];
    assert.equal(studentSchema.safeParse(incomplete).success, false, `${field} must be required`);
  }
  assert.equal(studentSchema.safeParse({ ...validStudent, motherName: "   " }).success, false);
  assert.equal(studentSchema.safeParse({ ...validStudent, dateOfBirth: "" }).success, false);
});
