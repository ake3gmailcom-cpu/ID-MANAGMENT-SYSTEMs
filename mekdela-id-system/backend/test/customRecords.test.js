import assert from "node:assert/strict";
import test from "node:test";
import {
  customRecordSchema,
  idCategorySchema,
  idCategoryRenameSchema,
  builtInTypeLabelSchema,
  validateFormValues,
} from "../src/routes/customRecords.js";

test("built-in ID type labels accept administrator names within card limits", () => {
  assert.equal(builtInTypeLabelSchema.safeParse({ name: "Undergraduate" }).success, true);
  assert.equal(builtInTypeLabelSchema.safeParse({ name: " " }).success, false);
  assert.equal(builtInTypeLabelSchema.safeParse({ name: "x".repeat(41) }).success, false);
});

test("custom ID category names can be changed without accepting empty labels", () => {
  assert.equal(idCategoryRenameSchema.safeParse({ name: "Alumni member" }).success, true);
  assert.equal(idCategoryRenameSchema.safeParse({ name: " " }).success, false);
  assert.equal(idCategoryRenameSchema.safeParse({ name: "x".repeat(101) }).success, false);
});

test("custom ID categories validate their labels and dropdown choices", () => {
  const category = {
    name: "Alumni",
    identifierLabel: "Alumni ID",
    fields: [
      { label: "Membership year", type: "number", required: true },
      { label: "Membership status", type: "select", required: true, options: ["Active", "Retired"] },
    ],
  };
  assert.equal(idCategorySchema.safeParse(category).success, true);
  assert.equal(idCategorySchema.safeParse({
    ...category,
    fields: [...category.fields, { label: "membership YEAR", type: "text" }],
  }).success, false);
  assert.equal(idCategorySchema.safeParse({
    ...category,
    fields: [{ label: "Status", type: "select", options: [] }],
  }).success, false);
});

test("custom ID registration accepts only string values for configured fields", () => {
  const registration = {
    categoryId: "e35b9d11-3f92-4967-9c2c-0f47e2d4d200",
    identifierNumber: "AL-1001",
    firstName: "Example",
    lastName: "Person",
    values: { field_1: "2025" },
  };
  assert.equal(customRecordSchema.safeParse(registration).success, true);
  assert.equal(customRecordSchema.safeParse({ ...registration, unexpected: "value" }).success, false);
  assert.equal(customRecordSchema.safeParse({ ...registration, values: { field_1: 2025 } }).success, false);
});

test("custom ID form validation enforces required and select fields", () => {
  const fields = [
    { key: "field_1", label: "Membership year", type: "number", required: true, options: [] },
    { key: "field_2", label: "Membership status", type: "select", required: true, options: ["Active", "Retired"] },
  ];
  assert.equal(validateFormValues(fields, { field_1: "2025", field_2: "Active" }), "");
  assert.equal(validateFormValues(fields, { field_1: "", field_2: "Active" }), "Membership year is required.");
  assert.equal(validateFormValues(fields, { field_1: "2025", field_2: "Unknown" }), "Choose a valid option for membership status.");
  assert.notEqual(validateFormValues(fields, { field_1: "2025", other: "Active" }), "");
});
