import { useEffect, useMemo, useState } from "react";
import api from "./services/api";

const FIELD_TYPES = [
  ["text", "Text"],
  ["date", "Date"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["number", "Number"],
  ["select", "Dropdown"],
];
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_SIZE = 2 * 1024 * 1024;

export function CustomRecordsPage({ canRegister }) {
  const [categories, setCategories] = useState([]);
  const [records, setRecords] = useState([]);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [categoryId, setCategoryId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedRecord, setSavedRecord] = useState(null);
  const [photoError, setPhotoError] = useState("");
  const [photoWarning, setPhotoWarning] = useState("");
  const activeCategories = useMemo(() => categories.filter((category) => category.isActive), [categories]);
  const selectedCategory = activeCategories.find((category) => category.id === categoryId) || activeCategories[0];

  async function loadRecords() {
    setLoading(true);
    setError("");
    try {
      const [categoryResponse, recordResponse] = await Promise.all([
        api.get("/id-categories"),
        api.get("/custom-records"),
      ]);
      setCategories(categoryResponse.data.categories || []);
      setRecords(recordResponse.data.records || []);
      if (!categoryId && categoryResponse.data.categories?.length) {
        const firstActive = categoryResponse.data.categories.find((category) => category.isActive);
        if (firstActive) setCategoryId(firstActive.id);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not load custom ID categories and records.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadRecords(); }, []);

  async function viewDetails(id) {
    setError("");
    try {
      const { data } = await api.get(`/custom-records/${id}`);
      setSelectedRecord(data.record);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not load the ID record details.");
    }
  }

  async function register(event) {
    event.preventDefault();
    if (!selectedCategory) {
      setError("Create and activate an ID category in System Settings first.");
      return;
    }
    if (photoError) {
      setError(photoError);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setPhotoWarning("");
    const form = new FormData(event.currentTarget);
    const formEntries = [...form.entries()];
    const values = Object.fromEntries(
      formEntries.filter(([key, value]) => key !== "photo" && key !== "faceSearchOptIn" && value !== ""),
    );
    const fieldValues = Object.fromEntries(
      selectedCategory.fields.map((field) => [field.key, String(form.get(field.key) || "")]),
    );
    const selectedPhoto = form.get("photo");
    const recordInput = {
      categoryId: selectedCategory.id,
      identifierNumber: values.identifierNumber,
      firstName: values.firstName,
      middleName: values.middleName,
      lastName: values.lastName,
      gender: values.gender,
      dateOfBirth: values.dateOfBirth,
      email: values.email,
      phone: values.phone,
      department: values.department,
      officeName: values.officeName,
      values: fieldValues,
    };
    let saved = savedRecord;
    let photoUploaded = Boolean(saved?.photoUploaded);
    let uploadWarning = "";
    try {
      if (!saved) {
        const { data } = await api.post("/custom-records", recordInput);
        saved = { record: data, recordInput, photoUploaded: false };
        setSavedRecord(saved);
      }
      if (!photoUploaded && selectedPhoto instanceof File && selectedPhoto.size > 0) {
        const image = new FormData();
        image.append("photo", selectedPhoto, selectedPhoto.name);
        try {
          await api.post(`/people/${saved.record.personId}/photo`, image);
          photoUploaded = true;
          saved = { ...saved, photoUploaded: true };
          setSavedRecord(saved);
        } catch (uploadError) {
          uploadWarning = uploadError.response?.data?.error || "The portrait could not be uploaded.";
        }
      }
      const { data: card } = await api.post("/cards", {
        personId: saved.record.personId,
        customRecordId: saved.record.id,
        expirationDate: values.expirationDate,
      });
      setNotice(`Record saved. Card ${card.cardNumber} is waiting for approval.${uploadWarning ? ` Portrait upload warning: ${uploadWarning}` : ""}`);
      setSavedRecord(null);
      setPhotoWarning("");
      setPhotoError("");
      setFormOpen(false);
      await loadRecords();
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || "Could not save this ID record.");
      if (saved) setSavedRecord(saved);
      if (uploadWarning) setPhotoWarning(uploadWarning);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">Registry</p><h1>Other ID Records</h1></div>
        {canRegister && activeCategories.length > 0 && (
          <button className="primary-button" onClick={() => {
            setError("");
            setFormOpen((open) => !open);
          }}>
            {formOpen ? "Close form" : "Register ID holder"}
          </button>
        )}
      </div>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      {formOpen && selectedCategory && (
        <form className="panel registration-form" onSubmit={register}>
          <div className="panel-heading"><div><p className="eyebrow">New record</p><h2>{selectedCategory.name} registration</h2></div></div>
          <div className="form-grid">
            <label>ID category
              <select value={selectedCategory.id} onChange={(event) => {
                setCategoryId(event.target.value);
                setSavedRecord(null);
                setPhotoError("");
              }} disabled={Boolean(savedRecord)}>
                {activeCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label>{selectedCategory.identifierLabel}<input name="identifierNumber" required maxLength="100" /></label>
            <label>First name<input name="firstName" required maxLength="100" /></label>
            <label>Middle name<input name="middleName" maxLength="100" /></label>
            <label>Last name<input name="lastName" required maxLength="100" /></label>
            <label>Gender<select name="gender" defaultValue=""><option value="">Select…</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
            <label>Date of birth<input name="dateOfBirth" type="date" max={new Date().toISOString().slice(0, 10)} /></label>
            <label>Email<input name="email" type="email" /></label>
            <label>Phone<input name="phone" type="tel" maxLength="30" /></label>
            <label>Department<input name="department" maxLength="255" /></label>
            <label>College / office<input name="officeName" maxLength="255" /></label>
            {selectedCategory.fields.map((field) => (
              <label key={field.key}>{field.label}{field.required ? " *" : ""}
                {field.type === "select" ? (
                  <select name={field.key} required={field.required} defaultValue="">
                    <option value="">Select…</option>
                    {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : (
                  <input
                    name={field.key}
                    type={field.type === "phone" ? "tel" : field.type}
                    required={field.required}
                    maxLength={field.type === "text" || field.type === "phone" || field.type === "email" ? 500 : undefined}
                  />
                )}
              </label>
            ))}
            <label>Card expires<input name="expirationDate" type="date" min={new Date().toISOString().slice(0, 10)} required defaultValue={`${new Date().getFullYear() + 1}-06-30`} /></label>
            <label className="photo-input">Portrait photograph
              <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                const file = event.target.files?.[0];
                setPhotoError("");
                if (!file) return;
                if (!PHOTO_TYPES.includes(file.type)) {
                  setPhotoError("Choose a JPG, PNG, or WebP portrait.");
                  event.target.value = "";
                } else if (file.size > MAX_PHOTO_SIZE) {
                  setPhotoError("The original photo must be 2 MB or smaller.");
                  event.target.value = "";
                }
              }} />
              <small>Optional. JPG, PNG or WebP; maximum 2 MB.</small>
            </label>
          </div>
          {photoError && <p className="photo-editor-error photo-selection-error" role="alert">{photoError}</p>}
          <div className="form-footer">
            <p>This creates a pending card application. Approval is required before QR issuance.</p>
            <button className="primary-button" type="submit" disabled={busy || Boolean(photoError)}>{busy ? "Saving…" : "Save record & apply for card"}</button>
          </div>
        </form>
      )}
      {activeCategories.length === 0 && (
        <article className="panel empty-note">
          No custom ID categories are active. A Super Administrator can add one in System Settings.
        </article>
      )}
      {!canRegister && activeCategories.length > 0 && (
        <article className="panel settings-description">You can view these records, but registration requires a Super Administrator or Registrar role.</article>
      )}
      {photoWarning && <div className="alert-banner" role="alert">The record was saved, but its portrait upload failed: {photoWarning}</div>}
      <article className="panel table-panel">
        <div className="table-toolbar">
          <strong>{records.length} custom record(s)</strong>
          <button className="secondary-button" onClick={loadRecords}>Refresh</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Category</th><th>Name</th><th>ID Number</th><th>Department / Office</th><th>Status</th>{canRegister && <th>Details</th>}</tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={canRegister ? 6 : 5} className="empty-state">Loading records…</td></tr>
                : records.length === 0 ? <tr><td colSpan={canRegister ? 6 : 5} className="empty-state">No custom ID records saved yet.</td></tr>
                  : records.map((record) => (
                    <tr key={record.id}>
                      <td>{record.categoryName}</td>
                      <td>{record.name}</td>
                      <td>{record.identificationNumber}</td>
                      <td>{record.department || record.officeName || "—"}</td>
                      <td><span className={`status-chip ${record.isActive ? "issued" : "revoked"}`}>{record.isActive ? "Active" : "Inactive"}</span></td>
                      {canRegister && <td><button className="text-button" type="button" onClick={() => viewDetails(record.id)}>View details</button></td>}
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </article>
      {selectedRecord && (
        <article className="panel custom-record-details">
          <div className="panel-heading">
            <div><p className="eyebrow">{selectedRecord.categoryName}</p><h2>{selectedRecord.firstName} {selectedRecord.middleName} {selectedRecord.lastName}</h2></div>
            <button type="button" className="secondary-button" onClick={() => setSelectedRecord(null)}>Close details</button>
          </div>
          <dl>
            <div><dt>ID number</dt><dd>{selectedRecord.identificationNumber}</dd></div>
            <div><dt>Email</dt><dd>{selectedRecord.email || "—"}</dd></div>
            <div><dt>Phone</dt><dd>{selectedRecord.phone || "—"}</dd></div>
            <div><dt>Department</dt><dd>{selectedRecord.department || "—"}</dd></div>
            <div><dt>College / office</dt><dd>{selectedRecord.officeName || "—"}</dd></div>
            {selectedRecord.fields.map((field) => (
              <div key={field.key}><dt>{field.label}</dt><dd>{selectedRecord.formValues[field.key] || "—"}</dd></div>
            ))}
          </dl>
        </article>
      )}
    </>
  );
}

export function IdCategorySettings({ onBuiltInTypeDraftChange = () => {} }) {
  const [categories, setCategories] = useState([]);
  const [builtInTypes, setBuiltInTypes] = useState([]);
  const [builtInNameDrafts, setBuiltInNameDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [identifierLabel, setIdentifierLabel] = useState("ID number");
  const [fields, setFields] = useState([]);
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldType, setFieldType] = useState("text");
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldOptions, setFieldOptions] = useState("");
  const [editingCategoryId, setEditingCategoryId] = useState("");
  const [editingCategoryName, setEditingCategoryName] = useState("");
  const [savingCategoryId, setSavingCategoryId] = useState("");
  const [savingBuiltInType, setSavingBuiltInType] = useState("");

  async function loadCategories() {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/id-categories");
      setCategories(data.categories || []);
      setBuiltInTypes(data.builtInTypes || []);
      setBuiltInNameDrafts(Object.fromEntries((data.builtInTypes || []).map((type) => [type.key, type.name])));
      (data.builtInTypes || []).forEach((type) => onBuiltInTypeDraftChange(type.key, type.name, false));
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not load ID categories.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadCategories(); }, []);

  function addField() {
    const label = fieldLabel.trim();
    if (fields.length >= 15) {
      setError("A category can have at most 15 custom form fields.");
      return;
    }
    if (!label) {
      setError("Enter a label for the form field.");
      return;
    }
    if (fields.some((field) => field.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setError("Form field labels must be unique.");
      return;
    }
    const options = fieldType === "select"
      ? fieldOptions.split(",").map((option) => option.trim()).filter(Boolean)
      : [];
    if (fieldType === "select" && options.length === 0) {
      setError("Enter comma-separated choices for the dropdown field.");
      return;
    }
    setFields((current) => [...current, { label, type: fieldType, required: fieldRequired, options }]);
    setFieldLabel("");
    setFieldOptions("");
    setFieldRequired(false);
    setError("");
  }

  async function saveCategory(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.post("/id-categories", { name, identifierLabel, fields });
      setCategories((current) => [...current, data.category].sort((a, b) => a.name.localeCompare(b.name)));
      setName("");
      setIdentifierLabel("ID number");
      setFields([]);
      setNotice(`${data.category.name} category and registration form added.`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not save the ID category.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleCategory(category) {
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch(`/id-categories/${category.id}/active`, { isActive: !category.isActive });
      setCategories((current) => current.map((item) => item.id === category.id ? data.category : item));
      setNotice(`${category.name} category ${data.category.isActive ? "activated" : "deactivated"}. Existing records and cards are retained.`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not change the category status.");
    }
  }

  async function renameCategory(category) {
    setSavingCategoryId(category.id);
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch(`/id-categories/${category.id}`, { name: editingCategoryName });
      setCategories((current) => current.map((item) => item.id === category.id ? data.category : item));
      setEditingCategoryId("");
      setEditingCategoryName("");
      setNotice(`${category.name} renamed to ${data.category.name}. Linked cards and QR verification now show the new type; reprint physical cards to update them.`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not rename the ID category.");
    } finally {
      setSavingCategoryId("");
    }
  }

  async function saveBuiltInType(type) {
    setSavingBuiltInType(type.key);
    setError("");
    setNotice("");
    try {
      const { data } = await api.patch(`/id-categories/built-in/${type.key}`, {
        name: builtInNameDrafts[type.key],
      });
      setBuiltInTypes((current) => current.map((item) => item.key === type.key ? data.builtInType : item));
      setBuiltInNameDrafts((current) => ({ ...current, [type.key]: data.builtInType.name }));
      onBuiltInTypeDraftChange(type.key, data.builtInType.name, true);
      setNotice(`${type.name} card type updated to ${data.builtInType.name}. Existing card previews and QR verification now use the new name; reprint physical cards to update them.`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not update the built-in card type.");
    } finally {
      setSavingBuiltInType("");
    }
  }

  return (
    <article className="panel id-category-settings">
      <div className="panel-heading"><div><p className="eyebrow">Record types</p><h2>ID Types</h2></div></div>
      <p className="settings-description">Manage all ID types from this section. Rename the Student or Staff/Employee card label, or add other types such as Alumni, Visitor, or Contractor with their own fields. Student and Staff registration forms stay specialized.</p>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      <form className="id-category-form" onSubmit={saveCategory}>
        <div className="form-grid">
          <label>Category name<input value={name} onChange={(event) => setName(event.target.value)} required minLength="2" maxLength="100" placeholder="e.g. Alumni" /></label>
          <label>ID number field label<input value={identifierLabel} onChange={(event) => setIdentifierLabel(event.target.value)} required minLength="2" maxLength="80" placeholder="e.g. Alumni ID" /></label>
        </div>
        <div className="category-field-builder">
          <h3>Registration form fields</h3>
          <div className="form-grid">
            <label>Field label<input value={fieldLabel} onChange={(event) => setFieldLabel(event.target.value)} maxLength="80" placeholder="e.g. Membership year" /></label>
            <label>Field type<select value={fieldType} onChange={(event) => setFieldType(event.target.value)}>{FIELD_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {fieldType === "select" && <label>Dropdown options<input value={fieldOptions} onChange={(event) => setFieldOptions(event.target.value)} placeholder="Active, Retired, Honorary" /></label>}
            <label className="category-required-field"><span><input type="checkbox" checked={fieldRequired} onChange={(event) => setFieldRequired(event.target.checked)} /> Required field</span></label>
          </div>
          <button type="button" className="secondary-button" onClick={addField}>Add form field</button>
          {fields.length > 0 && (
            <ul className="category-field-list">
              {fields.map((field, index) => (
                <li key={`${field.label}-${index}`}>
                  <span><strong>{field.label}</strong> · {field.type}{field.required ? " · required" : " · optional"}{field.options.length ? ` · ${field.options.join(", ")}` : ""}</span>
                  <button type="button" className="text-button" onClick={() => setFields((current) => current.filter((_, fieldIndex) => fieldIndex !== index))}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="form-footer"><p>Student and Staff are built-in categories. Custom categories are added without changing existing records.</p><button className="primary-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Add ID category"}</button></div>
      </form>
      <div className="category-list">
        <h3>Built-in ID types</h3>
        {builtInTypes.map((type) => (
          <div className="category-list-item" key={type.key}>
            <div className="category-list-copy">
              <strong>{type.key === "student" ? "Student card type" : "Staff / Employee card type"}</strong>
              <span>Current card label: {type.name}. <a href={type.managementPath}>Open {type.key} records</a>.</span>
            </div>
            <div className="category-list-actions">
              <input
                aria-label={`Card type label for ${type.key}`}
                value={builtInNameDrafts[type.key] || ""}
                onChange={(event) => {
                  const value = event.target.value;
                  setBuiltInNameDrafts((current) => ({ ...current, [type.key]: value }));
                  onBuiltInTypeDraftChange(type.key, value, true);
                }}
                minLength="2"
                maxLength="40"
              />
              <button type="button" className="secondary-button" disabled={savingBuiltInType === type.key} onClick={() => saveBuiltInType(type)}>
                {savingBuiltInType === type.key ? "Saving…" : "Update card label"}
              </button>
            </div>
          </div>
        ))}
        <h3 className="additional-categories-heading">Additional ID types</h3>
        {loading ? <p>Loading categories…</p> : categories.length === 0
          ? <p>No custom categories have been created.</p>
          : categories.map((category) => (
            <div className="category-list-item" key={category.id}>
              <div className="category-list-copy">
                {editingCategoryId === category.id
                  ? <input aria-label={`New name for ${category.name}`} value={editingCategoryName} onChange={(event) => setEditingCategoryName(event.target.value)} minLength="2" maxLength="100" />
                  : <strong>{category.name}</strong>}
                <span>{category.identifierLabel} · {category.fields.length} custom form field(s) · {category.isActive ? "Active" : "Inactive"}</span>
              </div>
              <div className="category-list-actions">
                {editingCategoryId === category.id ? (
                  <>
                    <button type="button" className="secondary-button" disabled={savingCategoryId === category.id} onClick={() => renameCategory(category)}>{savingCategoryId === category.id ? "Saving…" : "Save name"}</button>
                    <button type="button" className="text-button" onClick={() => { setEditingCategoryId(""); setEditingCategoryName(""); }}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="secondary-button" onClick={() => { setEditingCategoryId(category.id); setEditingCategoryName(category.name); }}>Rename</button>
                    <button type="button" className="secondary-button" onClick={() => toggleCategory(category)}>{category.isActive ? "Deactivate" : "Activate"}</button>
                  </>
                )}
              </div>
            </div>
          ))}
      </div>
    </article>
  );
}
